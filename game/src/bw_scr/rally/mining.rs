//! Convert the initial rally of a newly produced worker to a normal gather command.
//! Keep only generation-checked unit tags between frames. Existing idle workers never enter
//! the tracker, including when the player enables the option halfway through a game.
use super::{BwVars, Selection, plan::select};
use crate::bw::{self, Bw, commands::id};
use bw_dat::{Unit, UnitArray, UnitId, order, unit};
use parking_lot::Mutex;
use std::cell::Cell;

// A view of a single game frame. Only the Tracker lives across frames.
#[derive(Copy, Clone)]
struct World {
    local_player_id: u8,
    active_units: bw::unit::UnitIterator,
    array: UnitArray,
}

#[derive(Default)]
struct Tracker {
    frame: Option<u32>,
    jobs: Vec<Job>,
}

struct Job {
    worker: u32,
    producer: Option<u32>,
    gas_site: Option<bw::Point>,
}

static TRACKER: Mutex<Tracker> = Mutex::new(Tracker {
    frame: None,
    jobs: Vec::new(),
});

thread_local! {
    // These packets must not change or expand the player's extended selection.
    static SENDING: Cell<bool> = const { Cell::new(false) };
}

pub(super) fn sending() -> bool {
    SENDING.get()
}

fn trains(producer: UnitId, worker: UnitId) -> bool {
    matches!(
        (producer, worker),
        (unit::COMMAND_CENTER, unit::SCV)
            | (unit::NEXUS, unit::PROBE)
            | (unit::HATCHERY | unit::LAIR | unit::HIVE, unit::DRONE)
    )
}

fn zerg_base(u: Unit, player: u8) -> bool {
    u.player() == player && trains(u.id(), unit::DRONE) && !u.is_dying()
}

impl Tracker {
    fn tick(&mut self, bw: World, frame: u32) -> Vec<(u32, u32, bw::Point)> {
        let array = bw.array;
        if self.frame == Some(frame) {
            return Vec::new();
        }
        if self.frame.is_some_and(|previous| frame < previous) {
            self.jobs.clear();
        }
        self.frame = Some(frame);
        self.observe(bw);
        let mut orders = Vec::new();
        self.jobs.retain_mut(|job| match job.advance(bw) {
            Next::Cancel => false,
            Next::Wait => true,
            Next::Gather(target) => {
                orders.push((job.worker, array.to_unique_id(target), target.position()));
                false
            }
        });
        orders
    }

    fn watch(&mut self, worker: u32, producer: Option<u32>) {
        if let Some(job) = self.jobs.iter_mut().find(|job| job.worker == worker) {
            // A larva's link to the hatchery can disappear during the egg stage.
            if job.producer.is_none() {
                job.producer = producer;
            }
        } else {
            self.jobs.push(Job {
                worker,
                producer,
                gas_site: None,
            });
        }
    }

    fn observe(&mut self, bw: World) {
        let array = bw.array;
        let player = bw.local_player_id;
        for u in bw
            .active_units
            .filter(|u| u.player() == player && !u.is_dying())
        {
            match u.id() {
                unit::COMMAND_CENTER | unit::NEXUS => {
                    if let Some(child) = u.currently_building()
                        && child.player() == player
                        && trains(u.id(), child.id())
                        && !child.is_completed()
                    {
                        self.watch(array.to_unique_id(child), Some(array.to_unique_id(u)));
                    }
                }
                unit::LARVA | unit::EGG
                    if u.id() == unit::LARVA || u.first_queued_unit() == Some(unit::DRONE) =>
                {
                    let base = u.related().filter(|&b| zerg_base(b, player));
                    self.watch(array.to_unique_id(u), base.map(|b| array.to_unique_id(b)));
                }
                _ => (),
            }
        }
    }
}

// Drop an assignment as soon as the input is sent, even before the simulation applies it.
// In particular a Stop while waiting on a geyser must leave the worker stopped.
pub(super) fn manual_order(op: u8, extended: Option<&Selection>) {
    if !matches!(
        op,
        id::RIGHT_CLICK
            | id::RIGHT_CLICK_EXTENDED
            | id::TARGETED_ORDER
            | id::TARGETED_ORDER_EXTENDED
            | 0x0c
            | 0x1a
            | 0x1b
            | 0x2b
            | 0x2c
            | 0x2d
    ) {
        return;
    }
    let mut tracker = TRACKER.lock();
    if tracker.jobs.is_empty() {
        return;
    }
    let game = bw::get_bw();
    let Some(array) = (unsafe { game.unit_array() }) else {
        return;
    };
    let selected = unsafe { game.client_selection() };
    tracker.jobs.retain(|job| {
        !extended.is_some_and(|s| s.tags.contains(&job.worker))
            && !selected
                .iter()
                .flatten()
                .any(|&u| array.to_unique_id(u) == job.worker)
    });
}

#[derive(PartialEq, Eq, Debug)]
enum Resource {
    Minerals,
    Gas,
    Wait,
}

fn resource(kind: UnitId, owned: bool, completed: bool, remaining: u16) -> Option<Resource> {
    match kind {
        unit::MINERAL_FIELD_1 | unit::MINERAL_FIELD_2 | unit::MINERAL_FIELD_3 if remaining > 0 => {
            Some(Resource::Minerals)
        }
        unit::VESPENE_GEYSER => Some(Resource::Wait),
        unit::REFINERY | unit::EXTRACTOR | unit::ASSIMILATOR if owned => {
            // Depleted gas buildings still produce a reduced amount of gas.
            Some(if completed {
                Resource::Gas
            } else {
                Resource::Wait
            })
        }
        _ => None,
    }
}

fn resource_kind(u: Unit, player: u8) -> Option<Resource> {
    if u.is_dying() || u.is_hidden() || !u.is_visible_to(player) {
        return None;
    }
    let amount = match u.id() {
        unit::MINERAL_FIELD_1 | unit::MINERAL_FIELD_2 | unit::MINERAL_FIELD_3 => {
            u.resource_amount()
        }
        _ => 0,
    };
    resource(u.id(), u.player() == player, u.is_completed(), amount)
}

fn rally_target(bw: World, base: Unit) -> Option<(Unit, Resource)> {
    let kind = |u: Unit| resource_kind(u, bw.local_player_id).map(|kind| (u, kind));
    // All callers have checked the unit is a town hall, so the union holds a rally.
    let rally = unsafe { (**base).rally_pylon.rally };
    if let Some(target) = unsafe { Unit::from_ptr(rally.unit) } {
        return kind(target);
    }
    // A positional rally counts only if it is on the resource itself. Never search for a
    // nearby patch.
    let point = rally.pos;
    bw.active_units
        .filter_map(kind)
        .find(|(u, _)| u.position() == point || u.collision_rect().contains_point(&point))
}

fn following_rally(worker: Unit, target: Unit) -> bool {
    if worker.is_carrying_minerals()
        || worker.is_carrying_gas()
        || unsafe { !(**worker).order_queue_begin.is_null() }
    {
        return false;
    }
    match worker.order() {
        order::MOVE | order::FOLLOW => worker.target().map_or_else(
            || {
                target.position() == worker.target_pos()
                    || target.collision_rect().contains_point(&worker.target_pos())
            },
            |unit| unit == target,
        ),
        order::GUARD | order::PLAYER_GUARD | order::NOTHING | order::STOP => true,
        _ => false,
    }
}

enum Next {
    Wait,
    Cancel,
    Gather(Unit),
}

impl Job {
    fn advance(&mut self, bw: World) -> Next {
        let array = bw.array;
        let player = bw.local_player_id;
        let Some(worker) = array.get_by_unique_id(self.worker) else {
            return Next::Cancel;
        };
        if worker.player() != player || worker.is_hallucination() {
            return Next::Cancel;
        }
        match worker.id() {
            unit::LARVA => return Next::Wait,
            unit::EGG if worker.first_queued_unit() == Some(unit::DRONE) => return Next::Wait,
            unit::SCV | unit::DRONE | unit::PROBE => (),
            _ => return Next::Cancel,
        }
        if !worker.is_completed()
            || matches!(worker.order(), order::ZERG_BIRTH | order::RESET_COLLISION)
        {
            return Next::Wait;
        }
        if worker.is_hidden() {
            return Next::Cancel;
        }
        let base = if let Some(tag) = self.producer {
            array.get_by_unique_id(tag)
        } else {
            // When switching on during a Drone morph the larva may already be gone.
            // Require the native rally order to identify the destination in that case.
            if !matches!(worker.order(), order::MOVE | order::FOLLOW) {
                return Next::Cancel;
            }
            bw.active_units
                .filter(|&base| zerg_base(base, player))
                .find(|&base| {
                    rally_target(bw, base).is_some_and(|(t, _)| following_rally(worker, t))
                })
        };
        let Some(base) = base.filter(|b| b.player() == player && trains(b.id(), worker.id()))
        else {
            return Next::Cancel;
        };
        let Some((target, kind)) = rally_target(bw, base) else {
            return Next::Cancel;
        };
        if !following_rally(worker, target)
            || self
                .gas_site
                .is_some_and(|p| p != target.position() || kind == Resource::Minerals)
        {
            return Next::Cancel;
        }
        if kind == Resource::Wait {
            self.gas_site = Some(target.position());
            Next::Wait
        } else {
            Next::Gather(target)
        }
    }
}

fn gather_packets(worker: u32, target: u32, point: bw::Point, original: &[u32]) -> [Vec<u8>; 3] {
    let mut click = vec![id::RIGHT_CLICK_EXTENDED];
    click.extend_from_slice(&point.x.to_le_bytes());
    click.extend_from_slice(&point.y.to_le_bytes());
    click.extend_from_slice(&target.to_le_bytes());
    click.extend_from_slice(&unit::NONE.0.to_le_bytes());
    click.push(0);
    let restore = if original.is_empty() {
        let mut remove = select(&[worker]);
        remove[0] = id::SELECT_REMOVE_EXTENDED;
        remove
    } else {
        select(original)
    };
    [select(&[worker]), click, restore]
}

pub(super) fn step(bw: &BwVars, enabled: bool) {
    let mut tracker = TRACKER.lock();
    if !enabled || crate::replay_prefix::is_fast_forwarding() {
        tracker.frame = None;
        tracker.jobs.clear();
        return;
    }
    let Some(array) = bw.units else { return };
    let world = World {
        local_player_id: bw.local_player_id,
        active_units: bw.active_units,
        array,
    };
    let orders = tracker.tick(world, bw.game.frame_count());
    drop(tracker);
    if orders.is_empty() {
        return;
    }
    let original: Vec<_> = bw
        .client_selection
        .iter()
        .flatten()
        .map(|&u| array.to_unique_id(u))
        .collect();
    let game = bw::get_bw();
    SENDING.set(true);
    for (worker, target, point) in orders {
        for packet in gather_packets(worker, target, point, &original) {
            unsafe { (game.send_command)(packet.as_ptr(), packet.len()) };
        }
    }
    SENDING.set(false);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_training(base: UnitId, child: UnitId, run: impl FnOnce(World, *mut [bw::Unit; 3])) {
        // Keep the slots and sprite alive at stable addresses throughout the simulation.
        let mut sprite: bw::Sprite = unsafe { std::mem::zeroed() };
        sprite.visibility_mask = 1;
        let mut slots: [bw::Unit; 3] = unsafe { std::mem::zeroed() };
        for slot in &mut slots {
            slot.flingy.sprite = &raw mut sprite;
            slot.flags = 1;
            slot.order = order::PLAYER_GUARD.0;
            slot.build_queue = [unit::NONE.0; 5];
        }
        let array = unsafe { UnitArray::new(slots.as_mut_ptr(), slots.len()) };
        slots[0].unit_id = base.0;
        slots[0].flingy.next = &raw mut slots[1].flingy;
        slots[1].flingy.next = &raw mut slots[2].flingy;
        slots[1].unit_id = child.0;
        slots[1].flags = 0;
        if child == unit::LARVA {
            slots[1].related = &raw mut slots[0];
        } else {
            slots[0].secondary_order_target.unit = &raw mut slots[1];
        }
        slots[2].unit_id = unit::MINERAL_FIELD_1.0;
        slots[2].player = 11;
        slots[2].flingy.position = bw::Point { x: 180, y: 400 };
        slots[2].unit_specific2.resource.amount = 750;
        slots[0].rally_pylon.rally = bw::UnitRally {
            pos: slots[2].flingy.position,
            unit: &raw mut slots[2],
        };
        let world = World {
            local_player_id: 0,
            active_units: bw::unit::UnitIterator::new(array.get_by_unique_id(1)),
            array,
        };
        // World accesses these same slots through UnitArray. Passing an exclusive reference
        // would let optimized builds assume that the tracker cannot see fixture edits.
        run(world, &raw mut slots);
    }

    #[test]
    fn a_completed_worker_gets_one_order_and_existing_workers_get_none() {
        for (base, worker) in [
            (unit::COMMAND_CENTER, unit::SCV),
            (unit::NEXUS, unit::PROBE),
        ] {
            with_training(base, worker, |world, slots| unsafe {
                let mut tracker = Tracker::default();
                assert!(tracker.tick(world, 1).is_empty());
                (*slots)[0].secondary_order_target.unit = std::ptr::null_mut();
                (*slots)[1].flags = 1;
                (*slots)[1].order = order::MOVE.0;
                (*slots)[1].order_target.pos = (*slots)[2].flingy.position;
                let orders = tracker.tick(world, 2);
                assert_eq!(orders.len(), 1);
                assert_eq!((orders[0].0, orders[0].1), (2, 3));
                assert!(tracker.tick(world, 2).is_empty());
                assert!(tracker.tick(world, 3).is_empty());
                assert!(Tracker::default().tick(world, 3).is_empty());
            });
        }
    }

    #[test]
    fn drones_keep_their_own_hatchery_lair_or_hive_through_the_egg() {
        for base in [unit::HATCHERY, unit::LAIR, unit::HIVE] {
            with_training(base, unit::LARVA, |world, slots| unsafe {
                let mut tracker = Tracker::default();
                assert!(tracker.tick(world, 1).is_empty());
                (*slots)[1].related = std::ptr::null_mut();
                (*slots)[1].unit_id = unit::EGG.0;
                (*slots)[1].build_queue[0] = unit::DRONE.0;
                assert!(tracker.tick(world, 2).is_empty());
                (*slots)[1].unit_id = unit::DRONE.0;
                (*slots)[1].flags = 1;
                (*slots)[1].order = order::ZERG_BIRTH.0;
                assert!(tracker.tick(world, 3).is_empty());
                (*slots)[1].order = order::FOLLOW.0;
                (*slots)[1].order_target.unit = &raw mut (*slots)[2];
                assert_eq!(tracker.tick(world, 4).len(), 1);
                assert!(tracker.tick(world, 5).is_empty());
            });
        }
    }

    #[test]
    fn gas_waits_for_a_completed_owned_building_on_the_same_site() {
        for kind in [unit::EXTRACTOR, unit::REFINERY, unit::ASSIMILATOR] {
            with_training(unit::NEXUS, unit::PROBE, |world, slots| unsafe {
                let mut tracker = Tracker::default();
                (*slots)[2].unit_id = unit::VESPENE_GEYSER.0;
                tracker.tick(world, 1);
                (*slots)[1].flags = 1;
                assert!(tracker.tick(world, 2).is_empty());
                (*slots)[2].unit_id = kind.0;
                (*slots)[2].player = 0;
                (*slots)[2].flags = 0;
                assert!(tracker.tick(world, 3).is_empty());
                (*slots)[2].flags = 1;
                assert_eq!(tracker.tick(world, 4).len(), 1);
                assert!(tracker.tick(world, 5).is_empty());
            });
            assert_eq!(resource(kind, false, true, 5000), None);
        }
    }

    #[test]
    fn never_redirect_manual_orders_foreign_workers_or_reused_slots() {
        for case in 0..6 {
            with_training(unit::COMMAND_CENTER, unit::SCV, |world, slots| unsafe {
                let mut tracker = Tracker::default();
                tracker.tick(world, 1);
                (*slots)[1].flags = 1;
                match case {
                    0 => (*slots)[1].order = order::ATTACK_MOVE.0,
                    1 => (*slots)[1].player = 1,
                    2 => (*slots)[1].minor_unique_index = 1,
                    3 => (*slots)[2].unit_id = unit::MARINE.0,
                    4 => (*slots)[1].order = order::HARVEST_MINERALS_MOVE.0,
                    _ => (*slots)[0].minor_unique_index = 1,
                }
                assert!(tracker.tick(world, 2).is_empty());
                assert!(tracker.jobs.is_empty());
            });
        }
        for kind in [
            unit::MINERAL_FIELD_1,
            unit::MINERAL_FIELD_2,
            unit::MINERAL_FIELD_3,
        ] {
            assert_eq!(resource(kind, false, true, 0), None);
            assert_eq!(resource(kind, false, true, 1), Some(Resource::Minerals));
        }
    }

    #[test]
    fn click_uses_the_full_target_tag_and_restores_the_native_selection() {
        let point = bw::Point { x: 500, y: 1024 };
        let [worker, click, restore] = gather_packets(42, 0x1_0123, point, &[2, 3]);
        assert_eq!(worker, select(&[42]));
        assert_eq!(click, [0x60, 244, 1, 0, 4, 0x23, 1, 1, 0, 228, 0, 0]);
        assert_eq!(restore, select(&[2, 3]));
        let empty = gather_packets(42, 7, point, &[]);
        assert_eq!(empty[2], [0x65, 1, 42, 0, 0, 0]);
    }
}
