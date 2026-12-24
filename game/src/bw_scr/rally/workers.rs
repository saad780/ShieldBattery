//! The idle button and F3 use one list of selectable worker tags for the local player.
use super::{BwVars, available};
use crate::bw;
use crate::bw_scr::draw_overlay::unit_icon;
use bw_dat::{UnitArray, UnitId, order, unit};
use overlay_ui::worker_hud::{RESOURCE_PITCH, render_worker_hud};

/// StatRes owns all three resource icons, their labels and their hover areas. Its right
/// edge is inclusive. Allow for rounding when converting the viewport to dialog units.
fn resource_shift(right: i16, screen_width: f32, enabled: bool) -> i16 {
    let inset = screen_width - (f32::from(right) + 1.0);
    if enabled && inset.abs() <= 2.0 {
        -RESOURCE_PITCH
    } else if !enabled && (inset - f32::from(RESOURCE_PITCH)).abs() <= 2.0 {
        RESOURCE_PITCH
    } else {
        0
    }
}

/// Resource draws are already queued for this frame. Wait for the native bar to move
/// before painting the worker total in the cell vacated by supply.
pub(super) fn position_resources(bw: &BwVars, screen: egui::Rect, enabled: bool) -> bool {
    let Some(dialog) =
        bw::iter_dialogs(bw.dialogs.first()).find(|d| d.as_control().string() == "StatRes")
    else {
        return false;
    };
    let width = screen.width() * bw.view_height * 480.0 / screen.height();
    let mut area = dialog.as_control().dialog_coords();
    let shift = resource_shift(area.right, width, enabled);
    if shift != 0 {
        area.left += shift;
        area.right += shift;
        // Only the parent moves. All of the controls use dialog-relative coordinates.
        unsafe { (**dialog).control.area = area };
        return false;
    }
    true
}

#[derive(Default)]
pub(super) struct Workers {
    frame: Option<u32>,
    idle: Vec<u32>,
    previous: Option<u32>,
    total: u32,
    kind: Option<UnitId>,
}

impl Workers {
    pub(super) fn update(&mut self, bw: &BwVars, array: UnitArray) {
        let frame = bw.game.frame_count();
        if self.frame == Some(frame) {
            return;
        }
        self.frame = Some(frame);
        let player = bw.local_player_id;
        // Gas miners and passengers leave the active list but remain in the completed totals.
        // A player can own workers of more than one race.
        self.total = 0;
        self.kind = None;
        for id in [unit::DRONE, unit::SCV, unit::PROBE] {
            let count = bw.game.completed_count(player, id);
            if count > 0 {
                self.kind = (self.total == 0).then_some(id);
                self.total += count;
            }
        }
        self.idle.clear();
        if self.total == 0 {
            return;
        }
        for worker in bw.active_units {
            if worker.player() == player
                && worker.id().is_worker()
                && worker.is_completed()
                && matches!(
                    worker.order(),
                    order::STOP | order::GUARD | order::PLAYER_GUARD | order::NOTHING
                )
                && available(worker, player)
            {
                self.idle.push(array.to_unique_id(worker));
            }
        }
        self.idle.sort_unstable();
    }

    pub(super) fn next_idle(&mut self) -> Option<u32> {
        let index = self
            .previous
            .map_or(0, |tag| self.idle.partition_point(|&id| id <= tag));
        let tag = *self.idle.get(index).or(self.idle.first())?;
        self.previous = Some(tag);
        Some(tag)
    }

    /// `above` is the bottom left corner of the room above the minimap, when it isn't where the
    /// console usually has it.
    pub(super) fn draw(
        &self,
        ui: &egui::Ui,
        bw: &BwVars,
        above: Option<egui::Pos2>,
    ) -> Option<egui::Response> {
        render_worker_hud(
            ui,
            self.kind.map(|id| unit_icon(id, bw)),
            self.total,
            self.idle.len(),
            above,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resource_bar_moves_one_slot_and_restores_without_drifting() {
        for width in [640.0_f32, 853.333, 768.0, 1137.777] {
            let native = width as i16 - 1;
            let mut right = native;
            for enabled in [true, true, false, false, true, false] {
                right += resource_shift(right, width, enabled);
                assert_eq!(right, native - if enabled { 68 } else { 0 });
            }
        }
    }

    #[test]
    fn idle_cycle_survives_workers_starting_work_and_wraps() {
        let mut workers = Workers {
            idle: vec![4, 10, 22],
            ..Workers::default()
        };
        assert_eq!(workers.next_idle(), Some(4));
        workers.idle = vec![10, 22];
        assert_eq!(workers.next_idle(), Some(10));
        assert_eq!(workers.next_idle(), Some(22));
        assert_eq!(workers.next_idle(), Some(10));
        workers.idle.clear();
        assert_eq!(workers.next_idle(), None);
        workers.idle.push(2);
        assert_eq!(workers.next_idle(), Some(2));
    }
}
