//! A single production order goes to one matching building. Leave the command card on an
//! available building so another upgrade can be started without reselecting the group.
use super::{ACTIVE, Selection, TRAIN, resolve, select, shortest};
use crate::bw::commands::id;
use bw_dat::{Unit, UnitArray, UnitId, unit};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Order {
    Train(UnitId),
    Research(u8),
    Upgrade(u8),
}

impl Order {
    fn parse(command: &[u8]) -> Option<Self> {
        match *command {
            [id::TRAIN, a, b] => Some(Self::Train(UnitId(u16::from_le_bytes([a, b])))),
            [id::RESEARCH, tech] => Some(Self::Research(tech)),
            [id::UPGRADE, upgrade] => Some(Self::Upgrade(upgrade)),
            _ => None,
        }
    }

    // The primary card already checks player-wide prerequisites. An attached add-on
    // only satisfies the requirement for its own Factory or Starport.
    fn required_addon(self) -> Option<UnitId> {
        match self {
            Self::Train(unit::SIEGE_TANK_TANK) => Some(unit::MACHINE_SHOP),
            Self::Train(
                unit::DROPSHIP | unit::SCIENCE_VESSEL | unit::BATTLECRUISER | unit::VALKYRIE,
            ) => Some(unit::CONTROL_TOWER),
            _ => None,
        }
    }
}

#[derive(Default)]
pub(super) struct Production {
    cursor: usize,
    // Multiple key presses can arrive before the game applies even the first command.
    pending: Vec<(u32, Order)>,
}

/// Called once when the local player's turn reaches the simulation. Include failed orders
/// (for example, insufficient minerals) so they don't keep a building busy.
pub(in crate::bw_scr) fn production_ran(command: &[u8]) {
    if let Some(order) = Order::parse(command)
        && let Some(group) = ACTIVE.lock().as_mut()
    {
        group.production.ran(order);
    }
}

fn available(building: Unit) -> bool {
    building.is_completed()
        && building.is_landed_building()
        && !building.is_disabled()
        && !building.is_building_addon()
        && building.tech_in_progress().is_none()
        && building.upgrade_in_progress().is_none()
        && building.empty_build_slot().is_some()
}

/// A researching building normally shows only Cancel. Keep the whole group selected,
/// but let an available building of the same type supply the commands.
pub(super) fn promote_available(tags: &mut [u32], array: UnitArray, player: u8) -> bool {
    let Some(first) = tags.first().and_then(|&tag| resolve(array, tag, player)) else {
        return false;
    };
    if !first.id().is_building() || available(first) {
        return false;
    }
    let Some(index) = tags.iter().position(|&tag| {
        resolve(array, tag, player).is_some_and(|u| u.id() == first.id() && available(u))
    }) else {
        return false;
    };
    tags.swap(0, index);
    true
}

impl Production {
    fn ran(&mut self, order: Order) {
        if let Some(i) = self.pending.iter().position(|&(_, sent)| sent == order) {
            self.pending.remove(i);
        }
    }

    fn choose(&mut self, order: Order, queues: impl Iterator<Item = (u32, usize)>) -> Option<u32> {
        let queues = queues.map(|(tag, length)| {
            let pending = self.pending.iter().filter(|&&(t, _)| t == tag).count();
            (tag, length + pending)
        });
        let target = match order {
            Order::Train(_) => shortest(&queues.collect::<Vec<_>>(), &mut self.cursor)?,
            // Use the primary last, keeping its upgrade buttons available.
            _ => queues.filter(|&(_, length)| length == 0).last()?.0,
        };
        self.pending.push((target, order));
        Some(target)
    }
}

impl Selection {
    pub(super) fn distribute(&mut self, array: UnitArray, command: &[u8]) -> Option<Vec<Vec<u8>>> {
        if !self.buildings || self.enabled & TRAIN == 0 {
            return None;
        }
        let order = Order::parse(command)?;
        let first = resolve(array, *self.tags.first()?, self.player)?;
        if !matches!(order, Order::Train(_))
            && self
                .production
                .pending
                .iter()
                .any(|&(_, sent)| sent == order)
        {
            return Some(Vec::new());
        }
        let queues = self.tags.iter().filter_map(|&tag| {
            let u = resolve(array, tag, self.player)?;
            if u.id() != first.id() || !available(u) {
                return None;
            }
            if let Some(required) = order.required_addon()
                && !u
                    .addon()
                    .is_some_and(|a| a.id() == required && a.is_completed() && !a.is_disabled())
            {
                return None;
            }
            let length = (0..5).map_while(|slot| u.nth_queued_unit(slot)).count();
            Some((tag, length))
        });
        let tag = self.production.choose(order, queues)?;
        if tag == self.tags[0] {
            return None;
        }
        Some(vec![
            select(&[tag]),
            command.to_vec(),
            select(&self.tags[..1]),
        ])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bw;
    use bw_dat::upgrade;

    fn with_buildings(kind: UnitId, run: impl FnOnce(Selection, UnitArray)) {
        let mut sprite: bw::Sprite = unsafe { std::mem::zeroed() };
        let mut slots: [bw::Unit; 6] = unsafe { std::mem::zeroed() };
        for slot in &mut slots {
            slot.flingy.sprite = &raw mut sprite;
            slot.unit_id = kind.0;
            slot.build_queue = [unit::NONE.0; 5];
            slot.flags = 0x3;
        }
        slots[2].unit_id = unit::SUPPLY_DEPOT.0;
        slots[3].flags = 0x2; // Under construction.
        slots[4].flags = 0x5; // Lifted.
        slots[5].flags = 0x403; // Disabled.
        let array = unsafe { UnitArray::new(slots.as_mut_ptr(), slots.len()) };
        let group = Selection {
            tags: (1..=6).collect(),
            buildings: true,
            enabled: TRAIN,
            ..Selection::default()
        };
        run(group, array);
    }

    #[test]
    fn training_rotates_matching_available_buildings_and_restores_the_primary() {
        for (producer, child) in [
            (unit::BARRACKS, unit::MARINE),
            (unit::FACTORY, unit::VULTURE),
            (unit::GATEWAY, unit::ZEALOT),
        ] {
            with_buildings(producer, |mut group, array| {
                let cmd = [id::TRAIN, child.0 as u8, 0];
                for _ in 0..3 {
                    assert_eq!(group.distribute(array, &cmd), None);
                    assert_eq!(
                        group.distribute(array, &cmd),
                        Some(vec![select(&[2]), cmd.to_vec(), select(&[1])])
                    );
                }
                assert_eq!(group.production.pending.len(), 6);
            });
        }
    }

    #[test]
    fn rapid_training_counts_unprocessed_orders_and_releases_failed_ones() {
        let mut production = Production::default();
        let order = Order::Train(unit::MARINE);
        let queues = || [(1, 4), (2, 3), (3, 5)].into_iter();
        assert_eq!(production.choose(order, queues()), Some(2));
        assert_eq!(production.choose(order, queues()), Some(1));
        assert_eq!(production.choose(order, queues()), Some(2));
        assert_eq!(production.choose(order, queues()), None);
        production.ran(order);
        assert_eq!(production.choose(order, queues()), Some(2));
        assert_eq!(
            Order::Train(unit::SIEGE_TANK_TANK).required_addon(),
            Some(unit::MACHINE_SHOP)
        );
        assert_eq!(Order::Train(unit::VULTURE).required_addon(), None);
    }

    #[test]
    fn upgrade_and_research_orders_reserve_separate_buildings_once() {
        for (kind, first, second) in [
            (
                unit::EVOLUTION_CHAMBER,
                [id::UPGRADE, upgrade::CARAPACE.0 as u8],
                [id::UPGRADE, upgrade::ZERG_MELEE_ATTACKS.0 as u8],
            ),
            (
                unit::ACADEMY,
                [id::RESEARCH, bw_dat::tech::STIM_PACKS.0 as u8],
                [id::UPGRADE, 16],
            ),
        ] {
            with_buildings(kind, |mut group, array| {
                assert_eq!(
                    group.distribute(array, &first),
                    Some(vec![select(&[2]), first.to_vec(), select(&[1])])
                );
                assert_eq!(group.distribute(array, &first), Some(Vec::new()));
                assert_eq!(group.distribute(array, &second), None);
                assert_eq!(group.production.pending.len(), 2);
                group.enabled = 0;
                assert_eq!(group.distribute(array, &first), None);
            });
        }
    }
}
