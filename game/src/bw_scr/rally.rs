//! Local controls for opt-in private lobbies. Never put a raw unit pointer in retained state.
//! Each order is issued through the game's normal local selection and command path.
mod mining;
mod plan;
use self::plan::*;
use super::draw_overlay::BwVars;
use crate::bw::{self, commands::id};
use bw_dat::{Unit, UnitArray, order, unit};
use egui::{Color32, Modifiers, Pos2, Rect, pos2};
use parking_lot::Mutex;

#[derive(Default)]
struct Selection {
    tags: Vec<u32>,
    player: u8,
    buildings: bool,
    train: bool,
    cursor: usize,
}

static ACTIVE: Mutex<Option<Selection>> = Mutex::new(None);

fn available(unit: Unit, player: u8) -> bool {
    unit.player() == player
        && !unit.is_dying()
        && !unit.is_hidden()
        && (unit.id().is_building() || unsafe { super::can_be_group_selected(*unit) })
}

fn resolve(array: UnitArray, tag: u32, player: u8) -> Option<Unit> {
    array
        .get_by_unique_id(tag)
        .filter(|&u| available(u, player))
}

// Called on the game thread, before the command is put in the outgoing turn. The caller
// forwards returned packets directly so synthetic selects cannot recurse through this hook.
pub(super) fn expand(command: &[u8]) -> Option<Vec<Vec<u8>>> {
    let &op = command.first()?;
    if mining::sending() {
        return None;
    }
    let mut active = ACTIVE.lock();
    mining::manual_order(op, active.as_ref());
    let selection = active.as_mut()?;
    match op {
        id::SELECT
        | id::SELECT_EXTENDED
        | id::SELECT_ADD
        | id::SELECT_ADD_EXTENDED
        | id::SELECT_REMOVE
        | id::SELECT_REMOVE_EXTENDED
        | id::LEAVE_GAME => {
            *active = None;
            return None;
        }
        id::HOTKEY if command.get(1) == Some(&1) => {
            *active = None;
            return None;
        }
        id::RIGHT_CLICK
        | id::RIGHT_CLICK_EXTENDED
        | id::TARGETED_ORDER
        | id::TARGETED_ORDER_EXTENDED
        | 0x1a
        | 0x2b
        | 0x1f => (),
        _ => return None,
    }
    let array = unsafe { bw::get_bw().unit_array()? };
    let first = resolve(array, *selection.tags.first()?, selection.player)?;
    let units = selection.tags.iter().copied().filter_map(|tag| {
        let u = resolve(array, tag, selection.player)?;
        (u.id().is_building() == selection.buildings).then_some((tag, u))
    });
    if op == 0x1f {
        if !selection.train || !selection.buildings {
            return None;
        }
        let queues: Vec<_> = units
            .filter(|(_, u)| u.id() == first.id() && u.is_completed())
            .map(|(tag, u)| {
                let queue = unsafe { (**u).build_queue };
                (tag, queue.iter().filter(|&&x| x != unit::NONE.0).count())
            })
            .collect();
        let tag = shortest(&queues, &mut selection.cursor)?;
        if tag == selection.tags[0] {
            return None;
        }
        return Some(vec![
            select(&[tag]),
            command.to_vec(),
            select(&selection.tags[..1]),
        ]);
    }
    let tags: Vec<_> = units.map(|(tag, _)| tag).collect();
    Some(batches(&tags, selection.buildings, command))
}

enum Action {
    Army,
    Idle,
    Cycle,
    Group(usize, bool, bool),
    Box(Rect, bool, Vec<u32>),
}

#[derive(Default)]
pub(super) struct Controls {
    allowed: u32,
    enabled: u32,
    can_use_keys: bool,
    camera: CameraZoom,
    last_zoom: Option<f32>,
    start: Option<(Pos2, Vec<u32>)>,
    pending: Vec<Action>,
    groups: [Vec<u32>; 10],
    idle: Option<u32>,
    cycle: Vec<u32>,
    cycle_kind: Option<bw_dat::UnitId>,
    reset: bool,
}

impl Controls {
    pub(super) fn key(&mut self, key: i32, m: Modifiers) -> bool {
        if !self.can_use_keys || m.alt {
            return false;
        }
        let action = match key {
            0x30..=0x39 if self.enabled & GROUPS != 0 => {
                Action::Group((key - 0x30) as usize, m.ctrl, m.shift)
            }
            0x71 if self.enabled & ARMY != 0 && !m.ctrl && !m.shift => Action::Army,
            0x72 if self.enabled & IDLE != 0 && !m.ctrl && !m.shift => Action::Idle,
            9 if self.enabled & CYCLE != 0 && !m.ctrl => Action::Cycle,
            _ => return false,
        };
        self.pending.push(action);
        true
    }

    pub(super) fn pointer(&mut self, pos: Pos2, pressed: bool, shift: bool) {
        if !self.can_use_keys || self.enabled & (LIMIT | BUILDINGS) == 0 {
            return;
        }
        if pressed {
            let saved = ACTIVE
                .lock()
                .as_ref()
                .map(|s| s.tags.clone())
                .unwrap_or_default();
            self.start = Some((pos, saved));
        } else if let Some((start, saved)) = self.start.take()
            && start.distance(pos) > 5.0
        {
            self.pending
                .push(Action::Box(Rect::from_two_pos(start, pos), shift, saved));
        }
    }

    pub(super) fn wheel(&mut self, delta: i16) -> bool {
        if !self.can_use_keys || self.enabled & ZOOM == 0 || self.start.is_some() {
            return false;
        }
        self.camera.scroll(delta);
        true
    }

    fn zoom(&mut self, bw: &BwVars) {
        let view = bw.map_view;
        let game = bw::get_bw();
        unsafe {
            let Some(target) = self.camera.target(
                self.enabled & ZOOM != 0,
                game.zoom.resolve(),
                (view.width, view.height),
                bw.map_size,
            ) else {
                return;
            };
            game.zoom.write(target);
            (game.update_game_screen_size)(target);
            if self.last_zoom != Some(target) {
                self.last_zoom = Some(target);
                debug!(
                    "RallyRoom zoom {target:.3}: view width {} -> {} map pixels",
                    view.width,
                    game.game_screen_width_bwpx.resolve(),
                );
            }
            game.center_screen(&bw::Point {
                x: (view.left + view.width / 2) as i16,
                y: (view.top + view.height / 2) as i16,
            });
        }
    }

    fn install(&self, tags: &[u32], bw: &BwVars, array: UnitArray) {
        let player = bw.local_player_id;
        let mut tags: Vec<_> = tags
            .iter()
            .copied()
            .filter(|&tag| resolve(array, tag, player).is_some())
            .collect();
        let Some(first) = tags.first().and_then(|&tag| resolve(array, tag, player)) else {
            return;
        };
        let buildings = first.id().is_building();
        tags.retain(|&t| {
            resolve(array, t, player).is_some_and(|u| u.id().is_building() == buildings)
        });
        tags.truncate(if buildings && self.enabled & BUILDINGS == 0 {
            1
        } else {
            limit(self.enabled)
        });
        let n = if buildings { 1 } else { tags.len().min(12) };
        let primary: Vec<_> = tags[..n]
            .iter()
            .filter_map(|&t| resolve(array, t, player))
            .map(|u| *u)
            .collect();
        let game = bw::get_bw();
        let command = select(&tags[..n]);
        *ACTIVE.lock() = None;
        unsafe {
            game.engine_select(&primary);
            (game.send_command)(command.as_ptr(), command.len());
        }
        if tags.len() > n {
            *ACTIVE.lock() = Some(Selection {
                tags,
                player,
                buildings,
                train: self.enabled & TRAIN != 0,
                cursor: 0,
            });
        }
    }

    pub(super) fn step(&mut self, bw: &BwVars, mask: u32, width: f32, accepts_input: bool) {
        let allowed = if bw.game_started && !bw.is_replay_or_obs && bw.local_player_id < 8 {
            controls(mask)
        } else {
            0
        };
        if allowed != self.allowed {
            *ACTIVE.lock() = None;
            *self = Self {
                allowed,
                enabled: allowed,
                ..Default::default()
            };
        }
        mining::step(bw, self.enabled & AUTO_MINE != 0);
        if allowed == 0 {
            return;
        }
        self.can_use_keys = accepts_input;
        if !accepts_input {
            self.start = None;
        }
        self.zoom(bw);
        let Some(array) = bw.units else {
            return;
        };
        let player = bw.local_player_id;
        let mut current: Vec<_> = bw
            .client_selection
            .iter()
            .flatten()
            .copied()
            .filter(|&u| available(u, player))
            .map(|u| array.to_unique_id(u))
            .collect();
        let extended = ACTIVE.lock().as_ref().map(|s| s.tags.clone());
        if let Some(mut tags) = extended {
            let before = tags.len();
            tags.retain(|&tag| resolve(array, tag, player).is_some());
            if tags.is_empty() || current.iter().any(|tag| !tags.contains(tag)) {
                *ACTIVE.lock() = None;
            } else {
                if self.reset || tags.len() != before {
                    self.install(&tags, bw, array);
                }
                current = tags;
            }
        }
        self.reset = false;
        if self.cycle_kind.is_some_and(|kind| {
            current.is_empty()
                || current.iter().any(|&tag| {
                    !self.cycle.contains(&tag)
                        || resolve(array, tag, player).is_none_or(|u| u.id() != kind)
                })
        }) {
            self.cycle_kind = None;
            self.cycle.clear();
        }
        for action in std::mem::take(&mut self.pending) {
            let owned = bw.active_units.filter(|&u| available(u, player));
            let mut tags: Vec<u32> = match action {
                Action::Army => owned
                    .filter(|u| {
                        u.is_completed()
                            && !u.id().is_building()
                            && !u.id().is_worker()
                            && !matches!(
                                u.id(),
                                unit::OVERLORD
                                    | unit::LARVA
                                    | unit::EGG
                                    | unit::COCOON
                                    | unit::INTERCEPTOR
                                    | unit::SCARAB
                                    | unit::LURKER_EGG
                                    | unit::NUCLEAR_MISSILE
                            )
                    })
                    .map(|u| array.to_unique_id(u))
                    .collect(),
                Action::Idle => {
                    let mut idle: Vec<_> = owned
                        .filter(|u| {
                            u.id().is_worker()
                                && u.is_completed()
                                && matches!(
                                    u.order(),
                                    order::STOP
                                        | order::GUARD
                                        | order::PLAYER_GUARD
                                        | order::NOTHING
                                )
                        })
                        .map(|u| array.to_unique_id(u))
                        .collect();
                    idle.sort_unstable();
                    let Some(&tag) = idle
                        .iter()
                        .find(|&&tag| self.idle.is_none_or(|last| tag > last))
                        .or(idle.first())
                    else {
                        continue;
                    };
                    self.idle = Some(tag);
                    if let Some(u) = resolve(array, tag, player) {
                        unsafe {
                            bw::get_bw().center_screen(&u.position());
                        }
                    }
                    vec![tag]
                }
                Action::Group(index, store, add) => {
                    if store || add {
                        let group = &mut self.groups[index];
                        if store {
                            group.clear();
                        }
                        for &tag in &current {
                            if !group.contains(&tag) && group.len() < limit(self.enabled) {
                                group.push(tag);
                            }
                        }
                        continue;
                    }
                    self.groups[index].clone()
                }
                Action::Cycle => {
                    if self.cycle_kind.is_none() {
                        self.cycle = current.clone();
                    }
                    let mut kinds = Vec::new();
                    for &tag in &self.cycle {
                        if let Some(u) = resolve(array, tag, player)
                            && !kinds.contains(&u.id())
                        {
                            kinds.push(u.id());
                        }
                    }
                    if kinds.is_empty() {
                        continue;
                    }
                    let index = self
                        .cycle_kind
                        .and_then(|kind| kinds.iter().position(|&k| k == kind))
                        .map_or(0, |i| (i + 1) % kinds.len());
                    let kind = kinds[index];
                    self.cycle_kind = Some(kind);
                    self.cycle
                        .iter()
                        .copied()
                        .filter(|&tag| resolve(array, tag, player).is_some_and(|u| u.id() == kind))
                        .collect()
                }
                Action::Box(rect, shift, saved) => {
                    let mut found: Vec<_> = owned
                        .filter(|&u| rect.contains(screen_point(bw, u, width)))
                        .collect();
                    let buildings = found.iter().all(|u| u.id().is_building());
                    if buildings && self.enabled & BUILDINGS == 0 {
                        continue;
                    }
                    found.retain(|u| u.id().is_building() == buildings);
                    let mut selected = if !shift {
                        Vec::new()
                    } else if saved.is_empty() {
                        current.clone()
                    } else {
                        saved
                    };
                    for u in found {
                        let tag = array.to_unique_id(u);
                        if !selected.contains(&tag) {
                            selected.push(tag);
                        }
                    }
                    if selected.len() <= if buildings { 1 } else { 12 } {
                        continue;
                    }
                    selected
                }
            };
            tags.truncate(limit(self.enabled));
            if !tags.is_empty() {
                self.install(&tags, bw, array);
                current = tags;
            }
        }
    }

    pub(super) fn draw(&mut self, ctx: &egui::Context, bw: &BwVars, menu: bool) -> Option<Rect> {
        if self.allowed == 0 {
            return None;
        }
        let screen = ctx.viewport_rect();
        if !menu {
            let active = ACTIVE.lock();
            let selection = active.as_ref()?;
            let array = bw.units?;
            let painter = ctx.layer_painter(egui::LayerId::background());
            for &tag in &selection.tags {
                if let Some(u) = resolve(array, tag, bw.local_player_id)
                    && bw.map_view.contains(&u.position())
                {
                    let center = screen_point(bw, u, screen.width());
                    painter.circle_stroke(
                        center,
                        if selection.buildings { 22.0 } else { 10.0 },
                        (1.5, Color32::LIGHT_GREEN),
                    );
                }
            }
            painter.text(
                pos2(screen.center().x, 42.0),
                egui::Align2::CENTER_TOP,
                format!("{} selected", selection.tags.len()),
                egui::FontId::proportional(16.0),
                Color32::WHITE,
            );
            return None;
        }
        let before = self.enabled;
        let window = egui::Window::new("RallyRoom")
            .id(egui::Id::new("rally-controls"))
            .anchor(egui::Align2::LEFT_CENTER, [14.0, 0.0])
            .resizable(false)
            .collapsible(false)
            .order(egui::Order::Foreground)
            .show(ctx, |ui| {
                ui.label("Personal controls");
                for (flag, label) in [
                    (ZOOM, "Extended zoom (up to 1.5×)"),
                    (LIMIT, "Expanded selection"),
                    (BUILDINGS, "Multiple buildings"),
                    (GROUPS, "Extended control groups"),
                    (ARMY, "F2 · Select army"),
                    (IDLE, "F3 · Idle worker"),
                    (CYCLE, "Tab · Cycle types"),
                    (TRAIN, "Distribute training"),
                    (AUTO_MINE, "Auto-mine at resource rally points"),
                ] {
                    if self.allowed & flag == 0 {
                        continue;
                    }
                    let mut on = self.enabled & flag != 0;
                    if ui.checkbox(&mut on, label).changed() {
                        if on {
                            self.enabled |= flag & self.allowed;
                        } else {
                            self.enabled &= !flag;
                        }
                        if on && flag == TRAIN {
                            self.enabled |= BUILDINGS;
                        }
                        if !on && flag == BUILDINGS {
                            self.enabled &= !TRAIN;
                        }
                    }
                }
                if self.enabled & ZOOM != 0 {
                    ui.add(
                        egui::Slider::new(&mut self.camera.width, 1.0..=1.5)
                            .fixed_decimals(2)
                            .suffix("×")
                            .text("View width"),
                    );
                    ui.label("Mouse wheel down to zoom out, up to zoom in");
                }
                ui.horizontal(|ui| {
                    if ui.button("All off").clicked() {
                        self.enabled = 0;
                    }
                    if ui.button("Lobby defaults").clicked() {
                        self.enabled = self.allowed;
                        self.camera.width = 1.5;
                    }
                });
            });
        self.reset |= before != self.enabled;
        window.map(|w| w.response.rect)
    }
}

fn screen_point(bw: &BwVars, u: Unit, width: f32) -> Pos2 {
    let view = bw.map_view;
    let pos = u.position();
    let scale = width / view.width.max(1) as f32;
    pos2(
        (pos.x as f32 - view.left as f32) * scale,
        (pos.y as f32 - view.top as f32) * scale,
    )
}
