use std::sync::atomic::Ordering;

use bw_dat::dialog::Dialog;

use crate::bw;

use super::BwScr;

/// The dialogs that make up BW's bottom console, including the minimap.
///
/// Hiding is split three ways: the minimap and the command panel each have a visibility of their
/// own beside the console's ([`BwScr::set_console_visible`]). The whole list still matters for event
/// handling, since every one of these dialogs has to stop responding while it is hidden.
pub const CONSOLE_DIALOGS: &[&str] = &["StatPort", "Minimap", "Stat_F10", "StatBtn", "StatData"];

/// The minimap's dialog, which has a visibility of its own: observers routinely keep the minimap
/// while the rest of the console is hidden, which is what SC:R's own observer view renders.
pub const MINIMAP_DIALOG: &str = "Minimap";

/// The command-button panel, which in a replay carries SC:R's own playback controls.
///
/// A visibility of its own as well: the overlay's playback controls stand in for those controls, so
/// this panel goes while the console stays. A player who hides ours gets SC:R's back rather than no
/// controls at all.
pub const COMMAND_PANEL_DIALOG: &str = "StatBtn";

impl BwScr {
    pub fn console_hidden(&self) -> bool {
        self.console_hidden_state.load(Ordering::Relaxed)
    }

    /// Whether the console's art is held back from the screen: while the console is hidden.
    pub fn console_art_hidden(&self) -> bool {
        self.console_hidden()
    }

    /// Splits the console into pieces along the bottom of the screen, or puts it back together.
    ///
    /// The game view runs to the bottom of the screen under a split console, between and behind
    /// its pieces, as it does under a hidden one. The zoom the view is at is kept through the
    /// resize.
    pub unsafe fn set_split_console(&self, split: bool, view_height: f32) {
        unsafe {
            let was = self.split_console.swap(split, Ordering::Relaxed);
            if self.console_hidden() {
                return;
            }
            let original = f32::from_bits(
                self.original_game_screen_height_ratio
                    .load(Ordering::Relaxed),
            );
            if !(original > 0.0 && original <= 1.0) {
                return;
            }
            let height = if split || view_height < 1.0 {
                view_height
            } else {
                original
            };
            // A map load gives the view the map's own height back, which a split console undoes.
            let current = self.game_screen_height_ratio.as_ref().map(|r| r.resolve());
            if was != split || current.is_some_and(|current| current != height) {
                // Kept on the same spot of the map: the game's own clamp can read a bound that
                // isn't up to date yet and pull the view into the map's corner.
                let center = bw::Point {
                    x: (self.screen_x.resolve() + self.game_screen_width_bwpx.resolve() / 2) as i16,
                    y: (self.screen_y.resolve() + self.game_screen_height_bwpx.resolve() / 2)
                        as i16,
                };
                super::rally::resize_at_zoom(self.zoom.resolve(), || {
                    self.set_game_screen_height(height)
                });
                self.center_screen(&center);
            }
        }
    }

    /// Whether the console is split, as [`set_split_console`](Self::set_split_console) last left it.
    pub fn console_split(&self) -> bool {
        self.split_console.load(Ordering::Relaxed)
    }

    pub fn minimap_hidden(&self) -> bool {
        self.minimap_hidden_state.load(Ordering::Relaxed)
    }

    pub fn command_panel_hidden(&self) -> bool {
        self.command_panel_hidden_state.load(Ordering::Relaxed)
    }

    /// Whether a console dialog of this name is hidden right now, which is what its event handler
    /// drops events on.
    pub fn console_dialog_hidden(&self, name: &str) -> bool {
        self.console_hidden() || (name == COMMAND_PANEL_DIALOG && self.command_panel_hidden())
    }

    /// Shows or hides the console, leaving the minimap wherever
    /// [`set_minimap_visible`](Self::set_minimap_visible) last put it.
    ///
    /// The game view takes over the console's band while the console is hidden, so hiding and
    /// showing also resizes it. Hiding a dialog stops it drawing but not responding, so
    /// `bw_scr::dialog_hook` hooks these same dialogs and drops their events while this state says
    /// they are hidden.
    pub unsafe fn set_console_visible(
        &self,
        first_dialog: Option<Dialog>,
        visible: bool,
        view_height: f32,
    ) {
        unsafe {
            for dialog in bw::iter_dialogs(first_dialog) {
                // The command panel goes with the console band like the rest of it, but the
                // playback controls have a veto: showing the console again must not put SC:R's replay plate
                // back underneath ours.
                if is_command_panel_dialog(dialog) {
                    set_dialog_visible(dialog, visible && !self.command_panel_hidden());
                    continue;
                }
                if is_console_dialog(dialog) && !is_minimap_dialog(dialog) {
                    set_dialog_visible(dialog, visible);
                }
            }
            self.console_hidden_state.store(!visible, Ordering::Relaxed);
            let height = if visible && !self.console_split() {
                f32::from_bits(
                    self.original_game_screen_height_ratio
                        .load(Ordering::Relaxed),
                )
            } else {
                view_height
            };
            self.set_game_screen_height(height);
        }
    }

    /// Shows or hides the minimap on its own. The console's band and the game view's height are not
    /// this state's to move: the minimap draws over the game view at its own dialog coordinates.
    pub unsafe fn set_minimap_visible(&self, first_dialog: Option<Dialog>, visible: bool) {
        unsafe {
            for dialog in bw::iter_dialogs(first_dialog) {
                if is_minimap_dialog(dialog) {
                    set_dialog_visible(dialog, visible);
                }
            }
            self.minimap_hidden_state.store(!visible, Ordering::Relaxed);
        }
    }

    /// Hides a minimap dialog the game has just made, where the minimap is meant to be hidden. The
    /// hidden state outlives the dialogs it was applied to: the minimap can be put away before the
    /// game has made its dialog, and the game makes the console's dialogs again when it handles a
    /// replay seek itself.
    pub unsafe fn hide_new_minimap_if_hidden(&self, dialog: Dialog) {
        unsafe {
            if self.minimap_hidden() {
                set_dialog_visible(dialog, false);
            }
        }
    }

    /// Shows or hides SC:R's own replay controls, which live in the console's command panel.
    ///
    /// Part of the console band, so it can only be on screen while the console is: asking for it
    /// while the console is hidden records the wish and leaves the screen alone, and showing the
    /// console again is what carries it out.
    pub unsafe fn set_command_panel_visible(&self, first_dialog: Option<Dialog>, visible: bool) {
        unsafe {
            self.command_panel_hidden_state
                .store(!visible, Ordering::Relaxed);
            let visible = visible && !self.console_hidden();
            for dialog in bw::iter_dialogs(first_dialog) {
                if is_command_panel_dialog(dialog) {
                    set_dialog_visible(dialog, visible);
                }
            }
        }
    }

    /// Whether the game has given the console's band back to the console while it is hidden.
    ///
    /// Every map load sets the game view's height ratio to the map's own, and a replay seek SC:R
    /// handles itself reloads the map and makes the console dialogs anew, so a hidden console has to
    /// be hidden again after either: otherwise the view stops where the console was, over a black
    /// band.
    pub fn console_space_returned(&self, view_height: f32) -> bool {
        self.console_hidden()
            && self
                .game_screen_height_ratio
                .as_ref()
                .is_some_and(|ratio| unsafe { ratio.resolve() } != view_height)
    }

    unsafe fn set_game_screen_height(&self, value: f32) {
        unsafe {
            if let Some(ratio) = self.game_screen_height_ratio {
                ratio.write(value);
                let old_y = self.screen_y.resolve();
                (self.update_game_screen_size)(self.zoom.resolve());

                // Keep screen Y same as it was so that extra space is added/removed at bottom
                // where the console is.
                let max_y = self.screen_max_y().unwrap_or(0);
                let y = old_y.min(max_y);
                let x = self.screen_x.resolve();
                (self.move_screen)(x, y);
            }
        }
    }
}

unsafe fn set_dialog_visible(dialog: Dialog, visible: bool) {
    unsafe {
        let control = *dialog as *mut bw::scr::Control;
        if visible {
            (*control).flags |= 0x2;
        } else {
            (*control).flags &= !0x2;
        }
    }
}

fn is_console_dialog(dialog: Dialog) -> bool {
    CONSOLE_DIALOGS.contains(&dialog.as_control().string())
}

fn is_minimap_dialog(dialog: Dialog) -> bool {
    dialog.as_control().string() == MINIMAP_DIALOG
}

fn is_command_panel_dialog(dialog: Dialog) -> bool {
    dialog.as_control().string() == COMMAND_PANEL_DIALOG
}
