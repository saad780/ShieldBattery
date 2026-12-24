//! The split console: SC:R's own console for the player's race, scaled down and cut into pieces
//! along the bottom of the screen, with the game view running underneath and between them. With
//! the race's own art ([`hud_skin`]), the console's art is replaced by three pictures, and each of
//! its controls is fitted into a window of them.
//!
//! The game keeps laying out, drawing and hit testing its console where it always has. Each frame
//! the draws the console queued are moved to where they're shown ([`transform_draws`]), and the
//! cursor position SC:R reads while the cursor is over the console as shown is moved back to where
//! the game has that part of the console ([`map_cursor`]), so a click lands on the control drawn
//! under it. A click anywhere else is kept from the console's dialogs and goes to the game view.
//!
//! Positions here are shares of the UI (0.0 to 1.0 across, and up from the bottom), which is what
//! the game's draws are made in. The console's own dialogs are laid out in dialog units: 480 high,
//! and as wide as the screen's aspect ratio makes that.

use std::collections::HashMap;
use std::ptr::addr_of_mut;
use std::sync::LazyLock;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};

use parking_lot::Mutex;

use bw_dat::dialog::Dialog;

use super::draw_inject::{self, EMPTY_SUB_COMMANDS, warn_once};
use super::{console, hud_skin, scr};
use crate::bw;

/// The pieces, left to right: the minimap, the status panel, the portrait and the command card.
/// Each is also the element its dialogs' draws are placed by.
pub const MINIMAP: usize = 0;
pub const STATUS: usize = 1;
pub const PORTRAIT: usize = 2;
pub const COMMANDS: usize = 3;
const PIECES: usize = 4;

/// The parts of the console a race's art gives a window of their own, past the pieces': the menu
/// button, the minimap's two buttons, the APM count and the command card's nine buttons.
const MENU: usize = 4;
const MINIMAP_BUTTONS: [usize; 2] = [5, 6];
const APM: usize = 7;
const COMMAND_BUTTONS: usize = 8;
const ELEMENTS: usize = COMMAND_BUTTONS + 9;

/// How wide the art fades out where a piece is cut out of it, in dialog units.
const FADE_UNITS: f32 = 14.0;

/// The smallest and largest console sizes, in percent of SC:R's own.
pub const SCALE_PERCENT: std::ops::RangeInclusive<u8> = 50..=100;
pub const DEFAULT_SCALE_PERCENT: u8 = 70;

/// The console's dialogs that a piece holds, and the dialogs that only cover parts of its art so
/// that clicks there don't reach the game view.
const FLUFF_DIALOG: &str = "StatFluf";

/// How far a control is kept from the edges of its window in a race's art, in the art's pixels.
const MINIMAP_INSET: f32 = 2.0;
const BUTTON_INSET: f32 = 4.0;
const STATUS_INSET: f32 = 8.0;
const WELL_INSET: f32 = 8.0;

/// How tall the APM count's digits are, in dialog units, and how much of its window's height they
/// fill.
const APM_DIGIT_UNITS: f32 = 7.0;
const APM_FILL: f32 = 0.62;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Race {
    Zerg,
    Terran,
    Protoss,
}

/// Where a race's pieces are cut from the console, in dialog units from the dialogs they hold.
/// Each cut follows an edge of that race's art, so a piece ends the way the art does.
struct Cuts {
    /// How far past the minimap's dialog its piece reaches.
    minimap_right: f32,
    /// How far before and past the portrait's dialogs their piece reaches.
    portrait: [f32; 2],
    /// How far before the command card's dialog its piece starts.
    commands_left: f32,
    /// How much of the portrait's piece tucks under the status panel's right edge.
    join: f32,
}

fn cuts(race: Race) -> Cuts {
    match race {
        Race::Zerg => Cuts {
            minimap_right: 50.0,
            portrait: [20.0, 3.0],
            commands_left: 25.0,
            join: 8.0,
        },
        Race::Terran => Cuts {
            minimap_right: 26.0,
            portrait: [6.0, 2.0],
            commands_left: 6.0,
            join: 0.0,
        },
        Race::Protoss => Cuts {
            minimap_right: 26.0,
            portrait: [10.0, 4.0],
            commands_left: 10.0,
            join: 0.0,
        },
    }
}

/// One piece of the console's own art: a span of the console as the game lays it out, and where
/// that span is shown.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Piece {
    /// The span shown, across.
    pub src: [f32; 2],
    /// Where the span's left edge is shown.
    pub dest: f32,
    /// How high the part of the piece that takes clicks reaches, as the game lays it out.
    pub solid_top: f32,
    /// Whether the art fades out at the piece's left and right edges, where the piece is cut out
    /// of art that runs on.
    pub fades: [bool; 2],
}

/// How part of the console is shown: the point `from` is shown at `to`, and everything around it
/// scaled by `scale`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Place {
    from: [f32; 2],
    to: [f32; 2],
    scale: f32,
}

impl Place {
    fn to_screen(self, [x, y]: [f32; 2]) -> [f32; 2] {
        [
            self.to[0] + (x - self.from[0]) * self.scale,
            self.to[1] + (y - self.from[1]) * self.scale,
        ]
    }

    fn to_console(self, [x, y]: [f32; 2]) -> [f32; 2] {
        [
            self.from[0] + (x - self.to[0]) / self.scale,
            self.from[1] + (y - self.to[1]) / self.scale,
        ]
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Layout {
    /// Fraction of the native UI texture visible from the top of the display.
    pub view_height: f32,
    /// The console's size, in shares of SC:R's own: what a tooltip is shown at.
    pub scale: f32,
    places: [Place; ELEMENTS],
    hits: [Option<HitArea>; ELEMENTS],
    pub art: Art,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct HitArea {
    /// The button or control as shown, and its original interactive area, both in screen shares
    /// `[left, bottom, right, top]`. The artwork and the original hit area can have different sizes.
    shown: [f32; 4],
    console: [f32; 4],
}

impl HitArea {
    fn to_console(self, [x, y]: [f32; 2]) -> [f32; 2] {
        let [left, bottom, right, top] = self.shown;
        let [l, b, r, t] = self.console;
        [
            l + (x - left) / (right - left) * (r - l),
            b + (y - bottom) / (top - bottom) * (t - b),
        ]
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Art {
    /// The console's own art, cut along the pieces' spans.
    Native {
        pieces: [Piece; PIECES],
        /// How wide the art's fade is at a cut edge, as the game lays the console out.
        fade: f32,
    },
    /// A race's own pictures in place of the console's art.
    Race(RaceArt),
}

#[derive(Clone, Debug, PartialEq)]
pub struct RaceArt {
    pub race: Race,
    /// Each picture's rect on screen, `[left, bottom, right, top]`.
    pub shown: [[f32; 4]; hud_skin::PICTURES],
    /// Each picture's size in the UI's pixels, which its texture is made at.
    pub pixels: [[u32; 2]; hud_skin::PICTURES],
    /// The APM count's window on screen, `[left, bottom, right, top]`, and the scale its digits are
    /// shown at.
    apm: ([f32; 4], f32),
    /// Where a click on the art outside its windows is sent: a spot of the console no control
    /// covers.
    dead: [f32; 2],
}

/// What a point of the screen is over.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Hit {
    Element(usize),
    /// A race's art, outside its windows.
    Art,
}

/// The picture of a race's art that holds a piece.
fn picture_of(piece: usize) -> usize {
    match piece {
        MINIMAP => 0,
        COMMANDS => 2,
        _ => 1,
    }
}

/// The piece an element is part of.
fn piece_of(element: usize) -> usize {
    match element {
        MENU => PORTRAIT,
        APM => STATUS,
        e if MINIMAP_BUTTONS.contains(&e) => MINIMAP,
        e if e >= COMMAND_BUTTONS => COMMANDS,
        e => e,
    }
}

impl Layout {
    /// Where a point of the game's console, in an element, is shown.
    pub fn to_screen(&self, element: usize, point: [f32; 2]) -> [f32; 2] {
        self.places[element].to_screen(point)
    }

    /// Where the game has a point shown in an element.
    pub fn to_console(&self, element: usize, point: [f32; 2]) -> [f32; 2] {
        self.places[element].to_console(point)
    }

    /// The part of a piece that takes clicks, as shown: `[left, right, top]`.
    pub fn solid(&self, piece: usize) -> [f32; 3] {
        match &self.art {
            Art::Native { pieces, .. } => {
                let p = &pieces[piece];
                let [left, top] = self.to_screen(piece, [p.src[0], p.solid_top]);
                let [right, _] = self.to_screen(piece, [p.src[1], 0.0]);
                [left, right, top]
            }
            Art::Race(art) => {
                let [left, _, right, top] = art.shown[picture_of(piece)];
                [left, right, top]
            }
        }
    }

    pub fn shown_top(&self, piece: usize) -> f32 {
        1.0 - (1.0 - self.solid(piece)[2]) / self.view_height
    }

    /// How high the art of a piece reaches on screen.
    pub fn art_top(&self, piece: usize) -> f32 {
        match &self.art {
            // The console's art rises a little past its dialogs.
            Art::Native { .. } => self.shown_top(piece) + 0.035 * self.scale / self.view_height,
            Art::Race(_) => self.shown_top(piece),
        }
    }

    /// What is under a point on screen.
    fn hit_at(&self, [x, y]: [f32; 2]) -> Option<Hit> {
        let inside = |[l, b, r, t]: [f32; 4]| (l..r).contains(&x) && (b..t).contains(&y);
        match &self.art {
            Art::Native { .. } => (0..PIECES)
                .find(|&piece| {
                    let [left, right, top] = self.solid(piece);
                    (left..right).contains(&x) && (0.0..top).contains(&y)
                })
                .map(Hit::Element),
            Art::Race(art) => {
                // The controls' windows first, then the art around them.
                if let Some(element) = (0..ELEMENTS)
                    .rev()
                    .find(|&e| self.hits[e].is_some_and(|hit| inside(hit.shown)))
                {
                    return Some(Hit::Element(element));
                }
                (0..hud_skin::PICTURES)
                    .find(|&i| {
                        let [l, b, r, t] = art.shown[i];
                        inside(art.shown[i])
                            && hud_skin::opaque(art.race, i, [(x - l) / (r - l), (t - y) / (t - b)])
                    })
                    .map(|_| Hit::Art)
            }
        }
    }

    /// Where the game has a point that is shown over `hit`.
    fn to_console_hit(&self, hit: Hit, point: [f32; 2]) -> [f32; 2] {
        match (hit, &self.art) {
            (Hit::Element(element), Art::Race(_)) => {
                self.hits[element].map_or(point, |hit| hit.to_console(point))
            }
            (Hit::Element(element), Art::Native { .. }) => self.to_console(element, point),
            (Hit::Art, Art::Race(art)) => art.dead,
            (Hit::Art, Art::Native { .. }) => point,
        }
    }

    /// How a tooltip brought up over an element is shown: moved with the element, at the
    /// console's size.
    fn tooltip_place(&self, element: usize) -> Place {
        if let Some(hit) = self.hits[element] {
            return Place {
                from: [hit.console[0], hit.console[1]],
                to: [hit.shown[0], hit.shown[1]],
                scale: self.scale,
            };
        }
        Place {
            scale: self.scale,
            ..self.places[element]
        }
    }
}

/// The console dialogs' and controls' areas, in dialog units from the screen's top left.
#[derive(Clone, Copy, Debug, Default)]
pub struct Areas {
    pub minimap: Option<bw::Rect>,
    pub status: Option<bw::Rect>,
    /// The portrait and the menu button above it, together.
    pub portrait: Option<bw::Rect>,
    pub commands: Option<bw::Rect>,
    /// The minimap itself.
    pub minimap_view: Option<bw::Rect>,
    /// The minimap's two buttons, left to right.
    pub minimap_buttons: [Option<bw::Rect>; 2],
    /// The portrait's picture.
    pub portrait_view: Option<bw::Rect>,
    pub menu: Option<bw::Rect>,
    /// The command buttons, left to right and then down.
    pub buttons: [Option<bw::Rect>; 9],
    /// The largest of the dialogs that cover the console's art.
    pub fluff: Option<bw::Rect>,
}

fn union(a: Option<bw::Rect>, b: bw::Rect) -> bw::Rect {
    match a {
        Some(r) => bw::Rect {
            left: r.left.min(b.left),
            top: r.top.min(b.top),
            right: r.right.max(b.right),
            bottom: r.bottom.max(b.bottom),
        },
        None => b,
    }
}

fn rect_area(r: &bw::Rect) -> i32 {
    (i32::from(r.right) - i32::from(r.left)) * (i32::from(r.bottom) - i32::from(r.top))
}

impl Areas {
    pub unsafe fn read(first_dialog: Option<Dialog>) -> Areas {
        let mut areas = Areas::default();
        for dialog in bw::iter_dialogs(first_dialog) {
            let control = dialog.as_control();
            let area = unsafe { (**dialog).control.area };
            let name = control.string();
            let child_areas = dialog.children().map(|child| {
                let a = unsafe { (**child).area };
                (
                    child.id(),
                    bw::Rect {
                        left: area.left + a.left,
                        top: area.top + a.top,
                        right: area.left + a.right,
                        bottom: area.top + a.bottom,
                    },
                )
            });
            match name {
                console::MINIMAP_DIALOG => {
                    areas.minimap = Some(area);
                    for (id, rect) in child_areas {
                        match id {
                            1 => areas.minimap_view = Some(rect),
                            // Two buttons share the left one's place, one at a time.
                            2 | 4 => {
                                areas.minimap_buttons[0].get_or_insert(rect);
                            }
                            3 => areas.minimap_buttons[1] = Some(rect),
                            _ => (),
                        }
                    }
                }
                "StatData" => areas.status = Some(area),
                "StatPort" => {
                    areas.portrait = Some(union(areas.portrait, area));
                    if let Some((_, rect)) = child_areas.into_iter().find(|&(id, _)| id == 1) {
                        areas.portrait_view = Some(rect);
                    }
                }
                "Stat_F10" => {
                    areas.portrait = Some(union(areas.portrait, area));
                    if let Some((_, rect)) = child_areas.into_iter().find(|&(id, _)| id == 1) {
                        areas.menu = Some(rect);
                    }
                }
                console::COMMAND_PANEL_DIALOG => {
                    areas.commands = Some(area);
                    for (id, rect) in child_areas {
                        if let Ok(i @ 1..=9) = usize::try_from(id) {
                            areas.buttons[i - 1] = Some(rect);
                        }
                    }
                }
                FLUFF_DIALOG if areas.fluff.is_none_or(|f| rect_area(&area) > rect_area(&f)) => {
                    areas.fluff = Some(area);
                }
                _ => (),
            }
        }
        areas
    }
}

/// Lays the pieces of the console's own art out. `ui_width` is the UI's width in dialog units,
/// `status_art` the span of the status panel's own art (the game draws it as one picture of its
/// own), when it was drawn.
pub fn layout(
    race: Race,
    scale_percent: u8,
    ui_width: f32,
    areas: &Areas,
    status_art: Option<[f32; 3]>,
) -> Option<Layout> {
    let (minimap, status, portrait, commands) = (
        areas.minimap?,
        areas.status?,
        areas.portrait?,
        areas.commands?,
    );
    if ui_width < 100.0 {
        return None;
    }
    let cuts = cuts(race);
    let across = |x: f32| x / ui_width;
    let up = |y: i16| 1.0 - f32::from(y) / 480.0;
    let [status_left, status_right, status_top] = status_art.unwrap_or([
        across(f32::from(status.left) - 1.0),
        across(f32::from(status.right) + 20.0),
        up(status.top),
    ]);
    let src = [
        [
            0.0,
            across(f32::from(minimap.right) + 1.0 + cuts.minimap_right),
        ],
        [status_left, status_right],
        [
            across(f32::from(portrait.left) - cuts.portrait[0]),
            across(f32::from(portrait.right) + 1.0 + cuts.portrait[1]),
        ],
        [across(f32::from(commands.left) - cuts.commands_left), 1.0],
    ];
    let solid_top = [
        up(minimap.top),
        status_top.max(up(status.top)),
        up(portrait.top),
        up(commands.top),
    ];
    let width = |span: [f32; 2]| span[1] - span[0];
    let join = across(cuts.join);
    let middle = width(src[STATUS]) + width(src[PORTRAIT]) - join;
    // Narrow screens leave less room than wide ones: never let the pieces meet.
    let fit = 0.94 / (width(src[MINIMAP]) + middle + width(src[COMMANDS]));
    let scale = (f32::from(scale_percent) / 100.0).min(fit);
    let status_dest = 0.5 - middle * scale / 2.0;
    let dest = [
        0.0,
        status_dest,
        status_dest + (width(src[STATUS]) - join) * scale,
        1.0 - width(src[COMMANDS]) * scale,
    ];
    // The minimap's and the portrait's pieces end, and the command card's begins, partway along
    // art that the console carries on with.
    let fades = [[false, true], [false, false], [false, true], [true, false]];
    let pieces: [Piece; PIECES] = std::array::from_fn(|i| Piece {
        src: src[i],
        dest: dest[i],
        solid_top: solid_top[i],
        fades: fades[i],
    });
    let places = std::array::from_fn(|element| {
        let p = &pieces[piece_of(element)];
        Place {
            from: [p.src[0], 0.0],
            to: [p.dest, 0.0],
            scale,
        }
    });
    Some(Layout {
        view_height: 1.0,
        scale,
        places,
        hits: [None; ELEMENTS],
        art: Art::Native {
            pieces,
            fade: across(FADE_UNITS),
        },
    })
}

/// A rect, `[left, top, right, bottom]`, fitted into another without stretching and centred in
/// it: the scale and where it lands.
fn fit(src: [f32; 4], dest: [f32; 4]) -> (f32, [f32; 4]) {
    let (sw, sh) = (src[2] - src[0], src[3] - src[1]);
    let (dw, dh) = (dest[2] - dest[0], dest[3] - dest[1]);
    let scale = (dw / sw).min(dh / sh);
    let (w, h) = (sw * scale, sh * scale);
    let left = dest[0] + (dw - w) / 2.0;
    let top = dest[1] + (dh - h) / 2.0;
    (scale, [left, top, left + w, top + h])
}

fn inset(r: [f32; 4], by: f32) -> [f32; 4] {
    [r[0] + by, r[1] + by, r[2] - by, r[3] - by]
}

fn units(r: bw::Rect) -> [f32; 4] {
    [
        f32::from(r.left),
        f32::from(r.top),
        f32::from(r.right),
        f32::from(r.bottom),
    ]
}

/// Lays a race's art out along the bottom of a UI `target` pixels in size, and fits the console's
/// controls into its windows. `scale_percent` sizes the art so that its minimap is shown at the
/// size the console's own would be at that size.
pub fn race_layout(
    race: Race,
    scale_percent: u8,
    target: [u32; 2],
    areas: &Areas,
    button_draws: &[Option<[f32; 4]>; ELEMENTS],
) -> Option<Layout> {
    let skin = hud_skin::skin(race);
    let w = &skin.windows;
    let [tw, th] = target.map(|v| v as f32);
    if tw < 100.0 || th < 100.0 {
        return None;
    }
    let ui_width = 480.0 * tw / th;
    let px_per_unit = th / 480.0;
    let minimap_view = units(areas.minimap_view?);
    // The art's own pixels per dialog unit, with the minimap shown at its size in the console.
    let (art_per_unit, _) = fit(minimap_view, inset(w.minimap, MINIMAP_INSET));
    let widths: f32 = skin.pictures.iter().map(|p| p.size[0] as f32).sum();
    // Narrow screens leave less room than wide ones: never let the pictures meet.
    let units_per_art =
        (f32::from(scale_percent) / 100.0 / art_per_unit).min(0.94 * ui_width / widths);
    let mut shown = [[0.0; 4]; hud_skin::PICTURES];
    let mut pixels = [[0; 2]; hud_skin::PICTURES];
    // Each picture's top left in dialog units, and the dialog units an art pixel takes across and
    // down, after the picture is rounded to whole pixels.
    let mut frames = [([0.0; 2], [0.0; 2]); hud_skin::PICTURES];
    for (i, picture) in skin.pictures.iter().enumerate() {
        let [pw, ph] = picture.size.map(|v| v as f32);
        let width = (pw * units_per_art * px_per_unit).round().max(1.0);
        let height = (ph * units_per_art * px_per_unit).round().max(1.0);
        // The minimap's along the left edge, the command card's along the right, the status
        // panel's in the middle; all along the bottom.
        let left = match i {
            0 => 0.0,
            1 => ((tw - width) / 2.0).round(),
            _ => tw - width,
        };
        pixels[i] = [width as u32, height as u32];
        shown[i] = [left / tw, 0.0, (left + width) / tw, height / th];
        frames[i] = (
            [left / px_per_unit, (th - height) / px_per_unit],
            [width / px_per_unit / pw, height / px_per_unit / ph],
        );
    }
    let in_units = |picture: usize, r: hud_skin::Window| {
        let ([x, y], [sx, sy]) = frames[picture];
        [x + r[0] * sx, y + r[1] * sy, x + r[2] * sx, y + r[3] * sy]
    };
    let share = |[x, y]: [f32; 2]| [x / ui_width, 1.0 - y / 480.0];
    let shown_rect = |r: [f32; 4]| {
        let [l, b] = share([r[0], r[3]]);
        let [rr, t] = share([r[2], r[1]]);
        [l, b, rr, t]
    };

    let mut places = [Place::default(); ELEMENTS];
    let mut hits = [None; ELEMENTS];
    let mut place = |element: usize, area: [f32; 4], window: [f32; 4], takes_clicks: bool| {
        let src = button_draws[element].map_or(area, |[l, b, r, t]| {
            [
                l * ui_width,
                (1.0 - t) * 480.0,
                r * ui_width,
                (1.0 - b) * 480.0,
            ]
        });
        let (scale, fitted) = fit(src, window);
        places[element] = Place {
            from: share([src[0], src[3]]),
            to: share([fitted[0], fitted[3]]),
            scale,
        };
        if takes_clicks {
            hits[element] = Some(HitArea {
                shown: shown_rect(fitted),
                console: shown_rect(area),
            });
        }
    };
    let window = |picture: usize, r: hud_skin::Window, by: f32| in_units(picture, inset(r, by));
    place(
        MINIMAP,
        minimap_view,
        window(0, w.minimap, MINIMAP_INSET),
        true,
    );
    for (i, &element) in MINIMAP_BUTTONS.iter().enumerate() {
        if let Some(button) = areas.minimap_buttons[i] {
            place(
                element,
                units(button),
                window(0, w.minimap_buttons[i], BUTTON_INSET),
                true,
            );
        }
    }
    place(
        STATUS,
        units(areas.status?),
        window(1, w.status, STATUS_INSET),
        true,
    );
    place(
        PORTRAIT,
        units(areas.portrait_view?),
        window(1, w.portrait, BUTTON_INSET),
        true,
    );
    place(
        MENU,
        units(areas.menu?),
        window(1, w.menu, BUTTON_INSET),
        true,
    );
    let mut all_buttons: Option<bw::Rect> = None;
    let mut all_wells: Option<[f32; 4]> = None;
    for (i, button) in areas.buttons.iter().enumerate() {
        let Some(button) = *button else {
            continue;
        };
        let well = window(2, w.wells[i], WELL_INSET);
        place(COMMAND_BUTTONS + i, units(button), well, true);
        all_buttons = Some(union(all_buttons, button));
        all_wells = Some(match all_wells {
            Some(r) => [
                r[0].min(well[0]),
                r[1].min(well[1]),
                r[2].max(well[2]),
                r[3].max(well[3]),
            ],
            None => well,
        });
    }
    place(COMMANDS, units(all_buttons?), all_wells?, false);

    let apm_window = in_units(1, w.apm);
    let apm_scale = ((apm_window[3] - apm_window[1]) * APM_FILL / APM_DIGIT_UNITS)
        .min((apm_window[2] - apm_window[0]) * 0.9 / (4.0 * APM_DIGIT_UNITS));
    let fluff = units(areas.fluff?);
    let dead = share([(fluff[0] + fluff[2]) / 2.0, (fluff[1] + fluff[3]) / 2.0]);
    Some(Layout {
        view_height: 1.0,
        scale: units_per_art * art_per_unit,
        places,
        hits,
        art: Art::Race(RaceArt {
            race,
            shown,
            pixels,
            apm: (shown_rect(apm_window), apm_scale),
            dead,
        }),
    })
}

/// Whether the player splits the console, its size in percent, and whether it shows the race's
/// own art, as they last left them.
static PREFS: Mutex<(bool, u8, bool)> = Mutex::new((true, DEFAULT_SCALE_PERCENT, false));

/// Reads the player's saved choice from the app's local settings, which arrive before the game
/// starts. Missing or out-of-range values keep the defaults.
pub fn load_prefs(local: &serde_json::Map<String, serde_json::Value>) {
    let mut prefs = PREFS.lock();
    if let Some(on) = local.get("splitConsoleOn").and_then(|v| v.as_bool()) {
        prefs.0 = on;
    }
    if let Some(size) = local
        .get("splitConsoleSize")
        .and_then(|v| v.as_u64())
        .and_then(|v| u8::try_from(v).ok())
        .filter(|v| SCALE_PERCENT.contains(v))
    {
        prefs.1 = size;
    }
    if let Some(art) = local.get("splitConsoleArt").and_then(|v| v.as_bool()) {
        prefs.2 = art;
    }
}

/// The player's choice, for a new game's controls to start from.
pub fn saved_prefs() -> (bool, u8, bool) {
    *PREFS.lock()
}

/// Keeps the player's choice for the games after this one.
pub fn save_prefs(on: bool, size: u8, art: bool) {
    let mut prefs = PREFS.lock();
    if *prefs == (on, size, art) {
        return;
    }
    *prefs = (on, size, art);
    let mut saved = crate::app_messages::SettingsChanged::default();
    saved.local.insert("splitConsoleOn".into(), on.into());
    saved.local.insert("splitConsoleSize".into(), size.into());
    saved.local.insert("splitConsoleArt".into(), art.into());
    crate::game_thread::send_game_msg_to_async(
        crate::game_thread::GameThreadMessage::SettingsChanged(saved),
    );
}

/// Which piece a console dialog is shown in.
fn dialog_piece(name: &str) -> Option<usize> {
    match name {
        console::MINIMAP_DIALOG => Some(MINIMAP),
        "StatData" => Some(STATUS),
        "StatPort" | "Stat_F10" => Some(PORTRAIT),
        console::COMMAND_PANEL_DIALOG => Some(COMMANDS),
        _ => None,
    }
}

/// The element a console control's draws are placed by: its own window in a race's art, or its
/// dialog's piece. `child` is the control's id, for a dialog's child.
fn control_element(dialog: &str, child: Option<i16>) -> Option<usize> {
    let piece = dialog_piece(dialog)?;
    Some(match (dialog, child) {
        (console::MINIMAP_DIALOG, Some(2 | 4)) => MINIMAP_BUTTONS[0],
        (console::MINIMAP_DIALOG, Some(3)) => MINIMAP_BUTTONS[1],
        ("Stat_F10", _) => MENU,
        (console::COMMAND_PANEL_DIALOG, Some(id @ 1..=9)) => COMMAND_BUTTONS + id as usize - 1,
        _ => piece,
    })
}

/// What queued a range of draws.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Origin {
    /// The console's art, which runs under several pieces.
    Art,
    /// A console dialog or one of its controls, placed by one element.
    Element(usize),
    /// The tooltip, shown next to whatever control the cursor is over.
    Tooltip,
}

type ControlDrawFn =
    unsafe extern "C" fn(*mut bw::Control, i32, i32, *const bw::Rect, *const bw::Rect);
type LayerDrawFn = unsafe extern "C" fn(usize, usize, *mut std::ffi::c_void, *const bw::Rect, u32);

struct Frame {
    /// Draw command ranges, `start..end` in the commands array, and what queued them.
    tags: Vec<(u16, u16, Origin)>,
    /// Scratch space for excluding split-console draws from the native HUD pass.
    placed: Vec<bool>,
    /// The draw function each wrapped control had, by control address, and its element.
    controls: HashMap<usize, (usize, usize)>,
    /// The tooltip layer's own draw function.
    tooltip_draw: Option<LayerDrawFn>,
}

static FRAME: LazyLock<Mutex<Frame>> = LazyLock::new(|| {
    Mutex::new(Frame {
        tags: Vec::new(),
        placed: Vec::new(),
        controls: HashMap::new(),
        tooltip_draw: None,
    })
});

/// Whether the split console is up, which is what the hooks that keep the console's clicks and
/// draws in its pieces check before doing anything.
static ACTIVE: AtomicBool = AtomicBool::new(false);

pub fn active() -> bool {
    ACTIVE.load(Ordering::Relaxed)
}

unsafe fn command_count() -> u16 {
    unsafe { (*bw::get_bw().draw_commands.resolve()).draw_command_count }
}

fn tag(start: u16, end: u16, origin: Origin) {
    if end > start {
        FRAME.lock().tags.push((start, end, origin));
    }
}

/// Runs `draw`, the console's art, keeping track of the draws it queues.
pub fn draw_art<R>(draw: impl FnOnce() -> R) -> R {
    if !active() {
        return draw();
    }
    let start = unsafe { command_count() };
    let result = draw();
    tag(start, unsafe { command_count() }, Origin::Art);
    result
}

/// Starts a frame's draws, before the game queues any.
pub fn begin_frame() {
    FRAME.lock().tags.clear();
}

/// Gets the frame's console draws ready to be told apart: wraps the draw functions of the console's
/// dialogs and their controls, and the tooltip layer's. Runs after the game's per-frame HUD update,
/// which is what can give a control a new draw function (and what queues the console's art), and
/// before anything else is drawn.
pub unsafe fn prepare_frame(first_dialog: Option<Dialog>, tooltip_layer: *mut bw::GraphicLayer) {
    unsafe {
        let mut frame = FRAME.lock();
        if !active() {
            return;
        }
        for dialog in bw::iter_dialogs(first_dialog) {
            let dialog_control = dialog.as_control();
            let name = dialog_control.string();
            if dialog_piece(name).is_none() {
                continue;
            }
            let controls = std::iter::once((*dialog_control, None))
                .chain(dialog.children().map(|c| (*c, Some(c.id()))));
            for (control, id) in controls {
                let wrapper: ControlDrawFn = draw_control;
                if let Some(draw) = (*control).draw
                    && draw as usize != wrapper as usize
                    && let Some(element) = control_element(name, id)
                {
                    frame
                        .controls
                        .insert(control as usize, (draw as usize, element));
                    (*control).draw = Some(wrapper);
                }
            }
        }
        if !tooltip_layer.is_null() {
            let wrapper: LayerDrawFn = draw_tooltip;
            if let Some(draw) = (*tooltip_layer).draw_func
                && draw as usize != wrapper as usize
            {
                frame.tooltip_draw = Some(draw);
                (*tooltip_layer).draw_func = Some(wrapper);
            }
        }
    }
}

unsafe extern "C" fn draw_control(
    ctrl: *mut bw::Control,
    x: i32,
    y: i32,
    clip: *const bw::Rect,
    area: *const bw::Rect,
) {
    unsafe {
        let Some((draw, element)) = FRAME.lock().controls.get(&(ctrl as usize)).copied() else {
            return;
        };
        let draw: ControlDrawFn = std::mem::transmute(draw);
        let start = command_count();
        draw(ctrl, x, y, clip, area);
        tag(start, command_count(), Origin::Element(element));
    }
}

unsafe extern "C" fn draw_tooltip(
    a: usize,
    b: usize,
    param: *mut std::ffi::c_void,
    rect: *const bw::Rect,
    other_mode: u32,
) {
    unsafe {
        let Some(draw) = FRAME.lock().tooltip_draw else {
            return;
        };
        let start = command_count();
        draw(a, b, param, rect, other_mode);
        tag(start, command_count(), Origin::Tooltip);
    }
}

/// How many floats each vertex of a draw with this pixel shader takes, for the shaders the console
/// draws with. The position is always the first two.
fn floats_per_vertex(shader: u32) -> Option<usize> {
    match shader {
        // Texture, TextureBicubic, Video444, VideoYCbCr, PaletteColor, BlackAndWhite, Blur, and
        // Mask, which the minimap's fog of war is drawn with
        0 | 1 | 7 | 8 | 9 | 10 | 0x1b | 0x1c => Some(4),
        // FlatColor
        2 => Some(2),
        // VertexColored, Font
        4 | 6 => Some(5),
        _ => None,
    }
}

/// Whether a draw is the game drawing into a texture of its own (the minimap does), rather than
/// onto the screen.
unsafe fn draws_offscreen(command: &scr::DrawCommand) -> bool {
    unsafe {
        let mut sub = command.subcommands_pre.first;
        while !sub.is_null() {
            if !matches!((*sub).id, 1 | 2) {
                return true;
            }
            sub = (*sub).next;
        }
        false
    }
}

/// The draw's scissor rect, `[x, y, w, h]` up from the bottom left, if it has one.
unsafe fn scissor(command: &mut scr::DrawCommand) -> Option<*mut [f32; 4]> {
    unsafe {
        let mut sub = command.subcommands_pre.first;
        while !sub.is_null() {
            if (*sub).id == 1 {
                return Some(sub.add(1) as *mut [f32; 4]);
            }
            sub = (*sub).next;
        }
        None
    }
}

struct Vertices {
    data: *mut f32,
    floats: usize,
    count: usize,
}

impl Vertices {
    unsafe fn of(command: &scr::DrawCommand, vertex_buf: *mut scr::VertexBuffer) -> Option<Self> {
        unsafe {
            let floats = floats_per_vertex(command.shader_id)?;
            let data = ((*vertex_buf).buffer.data as *mut u8)
                .add(command.vertex_buffer_offset_bytes) as *mut f32;
            Some(Vertices {
                data,
                floats,
                count: command.used_vertex_count as usize,
            })
        }
    }

    unsafe fn positions(&self) -> impl Iterator<Item = *mut [f32; 2]> + '_ {
        (0..self.count).map(|i| unsafe { self.data.add(i * self.floats) as *mut [f32; 2] })
    }

    unsafe fn span(&self) -> Option<[f32; 2]> {
        unsafe {
            self.positions().fold(None, |span, p| {
                let x = (*p)[0];
                Some(span.map_or([x, x], |[a, b]: [f32; 2]| [a.min(x), b.max(x)]))
            })
        }
    }
}

/// The visible bounds of each button's textured quads, in screen shares. SC:R can draw the
/// button art outside its control's click area, depending on the race's console.
pub unsafe fn button_draws(
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    ui_target_id: u32,
) -> [Option<[f32; 4]>; ELEMENTS] {
    let mut bounds: [Option<[f32; 4]>; ELEMENTS] = [None; ELEMENTS];
    let frame = FRAME.lock();
    unsafe {
        for &(start, end, origin) in &frame.tags {
            let Origin::Element(element) = origin else {
                continue;
            };
            if element < MENU {
                continue;
            }
            for index in start..end {
                let command = &mut (*commands).commands[index as usize];
                if command.render_target_id != ui_target_id
                    || command.shader_id != 0
                    || command.used_vertex_count != 4
                    || draws_offscreen(command)
                {
                    continue;
                }
                let Some(vertices) = Vertices::of(command, vertex_buf) else {
                    continue;
                };
                let vertices = std::slice::from_raw_parts(vertices.data, 16);
                let Some(quad) = plain_quad(command, vertices) else {
                    continue;
                };
                let [mut l, mut b, mut r, mut t] = quad.rect;
                if let Some(clip) = scissor(command) {
                    let [x, y, w, h] = *clip;
                    l = l.max(x);
                    b = b.max(y);
                    r = r.min(x + w);
                    t = t.min(y + h);
                }
                if l < r && b < t {
                    bounds[element] = Some(match bounds[element] {
                        Some([x0, y0, x1, y1]) => [l.min(x0), b.min(y0), r.max(x1), t.max(y1)],
                        None => [l, b, r, t],
                    });
                }
            }
        }
    }
    bounds
}

/// The status panel's own art as queued this frame, `[left, right, top]`: the widest picture of the
/// console's art drawn whole, without a clip, over the middle of the status panel's dialog.
pub unsafe fn status_art(
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    status_middle: f32,
) -> Option<[f32; 3]> {
    unsafe {
        let frame = FRAME.lock();
        let mut best: Option<[f32; 3]> = None;
        for &(start, end, origin) in &frame.tags {
            if origin != Origin::Art {
                continue;
            }
            for index in start..end {
                let command = addr_of_mut!((*commands).commands[index as usize]);
                if scissor(&mut *command).is_some() || (*command).shader_id != 0 {
                    continue;
                }
                let Some(vertices) = Vertices::of(&*command, vertex_buf) else {
                    continue;
                };
                let Some([left, right]) = vertices.span() else {
                    continue;
                };
                if !(left..right).contains(&status_middle)
                    || best.is_some_and(|[l, r, _]| r - l >= right - left)
                {
                    continue;
                }
                let top = vertices.positions().map(|p| (*p)[1]).fold(0.0f32, f32::max);
                best = Some([left, right, top]);
            }
        }
        best
    }
}

/// Moves every console draw queued this frame to where it's shown. With the console's own art,
/// art that runs under more than one piece is drawn once for each, clipped to the piece, and art
/// under none of them isn't drawn. With a race's art, the console's art is replaced by the race's
/// pictures, `textures`, and the APM count is moved into its window.
pub unsafe fn transform_draws(
    layout: &Layout,
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    ui_target_id: u32,
    tooltip_element: Option<usize>,
    textures: Option<[usize; hud_skin::PICTURES]>,
) {
    unsafe {
        let tags = std::mem::take(&mut FRAME.lock().tags);
        let mut art = Vec::new();
        for &(start, end, origin) in &tags {
            for index in start..end {
                let command = addr_of_mut!((*commands).commands[index as usize]);
                if (*command).render_target_id != ui_target_id || draws_offscreen(&*command) {
                    continue;
                }
                let place = match origin {
                    Origin::Element(element) => layout.places[element],
                    Origin::Tooltip => match tooltip_element {
                        Some(element) => layout.tooltip_place(element),
                        None => continue,
                    },
                    Origin::Art => {
                        art.push(index);
                        continue;
                    }
                };
                move_draw(command, vertex_buf, &place);
            }
        }
        match &layout.art {
            Art::Native { pieces, fade } => {
                native_art(layout, pieces, *fade, commands, vertex_buf, &art)
            }
            Art::Race(race_art) => draw_race_art(race_art, commands, vertex_buf, &art, textures),
        }
    }
}

/// Moves a draw, and its clip, by `place`.
unsafe fn move_draw(
    command: *mut scr::DrawCommand,
    vertex_buf: *mut scr::VertexBuffer,
    place: &Place,
) {
    unsafe {
        let Some(vertices) = Vertices::of(&*command, vertex_buf) else {
            warn_once!(
                "Split console: no vertex layout for shader {}",
                (*command).shader_id
            );
            return;
        };
        for p in vertices.positions() {
            *p = place.to_screen(*p);
        }
        if let Some(rect) = scissor(&mut *command) {
            let [x, y, w, h] = *rect;
            let [x2, y2] = place.to_screen([x, y]);
            *rect = [x2, y2, w * place.scale, h * place.scale];
        }
    }
}

/// Keeps a draw off the screen.
unsafe fn hide_draw(command: *mut scr::DrawCommand, vertex_buf: *mut scr::VertexBuffer) {
    unsafe {
        if let Some(vertices) = Vertices::of(&*command, vertex_buf) {
            for p in vertices.positions() {
                *p = [-2.0, -2.0];
            }
        }
    }
}

/// Replaces the console's art with a race's pictures. The art's pictures are dropped; what else it
/// draws, the APM count, is centred in the count's window.
unsafe fn draw_race_art(
    race_art: &RaceArt,
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    art: &[u16],
    textures: Option<[usize; hud_skin::PICTURES]>,
) {
    unsafe {
        let mut template = None;
        let mut count: Option<[f32; 4]> = None;
        let mut text = Vec::new();
        for &index in art {
            let command = addr_of_mut!((*commands).commands[index as usize]);
            if (*command).shader_id == 0 {
                template.get_or_insert(command);
                hide_draw(command, vertex_buf);
                continue;
            }
            let Some(vertices) = Vertices::of(&*command, vertex_buf) else {
                hide_draw(command, vertex_buf);
                continue;
            };
            for p in vertices.positions() {
                let [x, y] = *p;
                count = Some(match count {
                    Some([l, b, r, t]) => [l.min(x), b.min(y), r.max(x), t.max(y)],
                    None => [x, y, x, y],
                });
            }
            text.push(command);
        }
        if let Some([l, b, r, t]) = count {
            let ([wl, wb, wr, wt], scale) = race_art.apm;
            let place = Place {
                from: [(l + r) / 2.0, (b + t) / 2.0],
                to: [(wl + wr) / 2.0, (wb + wt) / 2.0],
                scale,
            };
            for command in text {
                move_draw(command, vertex_buf, &place);
            }
        }
        let (Some(template), Some(textures)) = (template, textures) else {
            return;
        };
        for (i, &texture) in textures.iter().enumerate() {
            if let Err(e) = draw_picture(commands, vertex_buf, template, texture, race_art.shown[i])
            {
                warn_once!("Split console: couldn't draw the race's art: {e:?}");
            }
        }
    }
}

/// Queues a picture over `rect`, `[left, bottom, right, top]`, drawn where `template`, a draw of the
/// console's art, is: under the console's controls.
unsafe fn draw_picture(
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    template: *mut scr::DrawCommand,
    texture: usize,
    [left, bottom, right, top]: [f32; 4],
) -> Result<(), draw_inject::DrawError> {
    unsafe {
        let layer = draw_inject::layer_of(commands, template).unwrap_or(0);
        let vertices = draw_inject::allocate_vertices(vertex_buf, 4, 4);
        // The game's quads go bottom left, top left, bottom right, top right; textures run down
        // from their top row.
        let corners = [
            [left, bottom, 0.0, 1.0],
            [left, top, 0.0, 0.0],
            [right, bottom, 1.0, 1.0],
            [right, top, 1.0, 0.0],
        ];
        for (i, corner) in corners.iter().enumerate() {
            std::ptr::copy_nonoverlapping(corner.as_ptr(), vertices.data.add(i * 4), 4);
        }
        let picture = draw_inject::new_draw_command(commands, layer)
            .ok_or(draw_inject::DrawError::OutOfDrawCommands)?;
        std::ptr::copy_nonoverlapping(template, picture, 1);
        (*picture).shader_id = 0;
        (*picture).draw_mode = 0;
        (*picture).texture_ids = [0; 7];
        (*picture).texture_ids[0] = texture;
        (*picture).vertex_buffer_offset_bytes = vertices.byte_offset;
        (*picture).allocated_vertex_count = 4;
        (*picture).used_vertex_count = 4;
        (*picture).subcommands_pre = EMPTY_SUB_COMMANDS;
        (*picture).subcommands_post = EMPTY_SUB_COMMANDS;
        draw_inject::place_after(commands, template, picture);
        Ok(())
    }
}

/// Moves the console's own art into the pieces: drawn once for each piece it runs under, clipped
/// to it and faded where the piece's edge cuts through it.
unsafe fn native_art(
    layout: &Layout,
    pieces: &[Piece; PIECES],
    fade: f32,
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    art: &[u16],
) {
    unsafe {
        for &index in art {
            let command = addr_of_mut!((*commands).commands[index as usize]);
            let Some(vertices) = Vertices::of(&*command, vertex_buf) else {
                continue;
            };
            let Some([left, right]) = vertices.span() else {
                continue;
            };
            let clip = scissor(&mut *command).map(|rect| *rect);
            let visible = match clip {
                Some([x, _, w, _]) => [left.max(x), right.min(x + w)],
                None => [left, right],
            };
            let original: Vec<f32> =
                std::slice::from_raw_parts(vertices.data, vertices.count * vertices.floats)
                    .to_vec();
            // A plain quad of art, `[left, bottom, right, top]` with its texture coordinates, can
            // be faded out at a cut. Anything else is cut sharp.
            let quad = plain_quad(&*command, &original);
            let mut first = true;
            for (piece, p) in pieces.iter().enumerate() {
                let span = [visible[0].max(p.src[0]), visible[1].min(p.src[1])];
                if span[1] - span[0] <= 0.0005 {
                    continue;
                }
                // Faded where the piece's edge cuts through this art.
                let fade_left = p.fades[0] && quad.is_some() && span[0] > visible[0] + 0.0005;
                let fade_right = p.fades[1] && quad.is_some() && span[1] < visible[1] - 0.0005;
                let solid = [
                    span[0] + if fade_left { fade } else { 0.0 },
                    span[1] - if fade_right { fade } else { 0.0 },
                ];
                let [x0, _] = layout.to_screen(piece, [solid[0], 0.0]);
                let [x1, _] = layout.to_screen(piece, [solid[1].max(solid[0]), 0.0]);
                let rect = [x0, 0.0, x1 - x0, 1.0];
                if first {
                    first = false;
                    for p in vertices.positions() {
                        *p = layout.to_screen(piece, *p);
                    }
                    if let Some(old) = scissor(&mut *command) {
                        *old = rect;
                    } else if draw_inject::add_scissor(commands, command, rect).is_err() {
                        warn_once!("Split console: out of room for a scissor");
                    }
                } else if let Err(e) = duplicate(
                    commands,
                    vertex_buf,
                    command,
                    &original,
                    vertices.floats,
                    |pos| layout.to_screen(piece, pos),
                    rect,
                ) {
                    warn_once!("Split console: couldn't draw art twice: {e:?}");
                }
                if let Some(quad) = &quad {
                    let place = |pos| layout.to_screen(piece, pos);
                    let strips = [
                        (fade_left, [span[0], solid[0]], [0.0, 1.0]),
                        (fade_right, [solid[1], span[1]], [1.0, 0.0]),
                    ];
                    for (on, strip, alpha) in strips {
                        if on
                            && let Err(e) =
                                fade_strip(commands, vertex_buf, command, quad, strip, alpha, place)
                        {
                            warn_once!("Split console: couldn't fade art: {e:?}");
                        }
                    }
                }
            }
            if first {
                // Under no piece: kept off the screen.
                for p in vertices.positions() {
                    *p = [-2.0, -2.0];
                }
            }
        }
    }
}

/// A quad of art as the game queued it: `[left, bottom, right, top]` on screen, and the texture
/// coordinates at its left and right edges and its bottom and top. Only plain textured quads, which
/// is what the console's art is.
struct Quad {
    rect: [f32; 4],
    u: [f32; 2],
    v: [f32; 2],
}

fn plain_quad(command: &scr::DrawCommand, vertices: &[f32]) -> Option<Quad> {
    if command.shader_id != 0 || command.draw_mode != 0 || vertices.len() != 16 {
        return None;
    }
    let corner = |i: usize| {
        [
            vertices[i * 4],
            vertices[i * 4 + 1],
            vertices[i * 4 + 2],
            vertices[i * 4 + 3],
        ]
    };
    let (left, right) = (corner(0), corner(3));
    // The game's quads go bottom left, top left, bottom right, top right.
    let quad = Quad {
        rect: [left[0], left[1], right[0], right[1]],
        u: [left[2], right[2]],
        v: [left[3], right[3]],
    };
    let matches = |i: usize, x: f32, y: f32, u: f32, v: f32| {
        let c = corner(i);
        (c[0] - x).abs() < 1e-4
            && (c[1] - y).abs() < 1e-4
            && (c[2] - u).abs() < 1e-4
            && (c[3] - v).abs() < 1e-4
    };
    let [l, b, r, t] = quad.rect;
    (matches(1, l, t, quad.u[0], quad.v[1]) && matches(2, r, b, quad.u[1], quad.v[0]) && r > l)
        .then_some(quad)
}

/// Draws the part of `quad` between `strip`'s two edges, as the game lays the console out, fading
/// from `alpha[0]` at the left edge to `alpha[1]` at the right, placed by `place`.
unsafe fn fade_strip(
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    command: *mut scr::DrawCommand,
    quad: &Quad,
    strip: [f32; 2],
    alpha: [f32; 2],
    place: impl Fn([f32; 2]) -> [f32; 2],
) -> Result<(), draw_inject::DrawError> {
    unsafe {
        let [left, bottom, right, top] = quad.rect;
        let u = |x: f32| quad.u[0] + (quad.u[1] - quad.u[0]) * (x - left) / (right - left);
        // Every channel scaled by the alpha, which fades whether the art's colors are stored
        // premultiplied or not.
        let color = |a: f32| {
            let a = (a.clamp(0.0, 1.0) * 255.0).round() as u32;
            f32::from_bits(a | a << 8 | a << 16 | a << 24)
        };
        let corners = [
            (strip[0], bottom, quad.v[0], alpha[0]),
            (strip[0], top, quad.v[1], alpha[0]),
            (strip[1], bottom, quad.v[0], alpha[1]),
            (strip[1], top, quad.v[1], alpha[1]),
        ];
        let vertices = draw_inject::allocate_vertices(vertex_buf, 5, 4);
        for (i, (x, y, v, a)) in corners.into_iter().enumerate() {
            let [px, py] = place([x, y]);
            let at = vertices.data.add(i * 5);
            for (k, value) in [px, py, u(x), v, color(a)].into_iter().enumerate() {
                at.add(k).write(value);
            }
        }
        let indices = draw_inject::allocate_indices(vertex_buf, 6);
        for (i, index) in [0u16, 1, 2, 2, 1, 3].into_iter().enumerate() {
            indices.data.add(i).write(index);
        }
        let layer = draw_inject::layer_of(commands, command).unwrap_or(0);
        let fade = draw_inject::new_draw_command(commands, layer)
            .ok_or(draw_inject::DrawError::OutOfDrawCommands)?;
        std::ptr::copy_nonoverlapping(command, fade, 1);
        (*fade).shader_id = 4;
        (*fade).draw_mode = 1;
        (*fade).vertex_buffer_offset_bytes = vertices.byte_offset;
        (*fade).index_buffer_offset_bytes = indices.byte_offset;
        (*fade).allocated_vertex_count = 4;
        (*fade).used_vertex_count = 4;
        (*fade).subcommands_pre = EMPTY_SUB_COMMANDS;
        (*fade).subcommands_post = EMPTY_SUB_COMMANDS;
        draw_inject::place_after(commands, command, fade);
        Ok(())
    }
}

/// Queues a copy of `command` in its layer, with `original`'s vertices moved by `place` and the
/// draw clipped to `rect`.
unsafe fn duplicate(
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    command: *mut scr::DrawCommand,
    original: &[f32],
    floats: usize,
    place: impl Fn([f32; 2]) -> [f32; 2],
    rect: [f32; 4],
) -> Result<(), draw_inject::DrawError> {
    unsafe {
        let count = original.len() / floats;
        let layer = draw_inject::layer_of(commands, command).unwrap_or(0);
        let alloc = draw_inject::allocate_vertices(vertex_buf, floats as u32, count as u32);
        let mut moved = original.to_vec();
        for vertex in moved.chunks_mut(floats) {
            let [x, y] = place([vertex[0], vertex[1]]);
            vertex[0] = x;
            vertex[1] = y;
        }
        std::ptr::copy_nonoverlapping(moved.as_ptr(), alloc.data, moved.len());
        let copy = draw_inject::new_draw_command(commands, layer)
            .ok_or(draw_inject::DrawError::OutOfDrawCommands)?;
        std::ptr::copy_nonoverlapping(command, copy, 1);
        (*copy).vertex_buffer_offset_bytes = alloc.byte_offset;
        (*copy).subcommands_pre = EMPTY_SUB_COMMANDS;
        (*copy).subcommands_post = EMPTY_SUB_COMMANDS;
        // Drawn where the original is among the console's draws: the portrait and other
        // controls go over the art.
        draw_inject::place_after(commands, command, copy);
        draw_inject::add_scissor(commands, copy, rect)
    }
}

/// SC:R centers a 16:9 viewport even when the backbuffer is wider. Keep its horizontal
/// projection and use the matching fraction of the 480 rows, starting at the top. A 4:3
/// surface belongs to SD or the player's explicit pillarbox choice.
pub fn view_height(back: &scr::RenderTarget, ui: &scr::RenderTarget) -> f32 {
    if back.x <= 0
        || back.y != 0
        || back.width == 0
        || back.height == 0
        || ui.height == 0
        || (ui.width as f32 / ui.height as f32 - 16.0 / 9.0).abs() > 0.005
    {
        return 1.0;
    }
    let fraction = back.height as f32 * (16.0 / 9.0) / back.width as f32;
    if fraction < 0.999 { fraction } else { 1.0 }
}

/// Place native UI elements inside the part of the game texture shown on screen. Both
/// axes use the same scale so text, minimap tiles and command buttons retain their shape.
fn fit_to_view(anchor: f32, height: f32) -> Place {
    Place {
        from: [anchor, 1.0],
        to: [anchor, 1.0],
        scale: height,
    }
}

impl Layout {
    fn fit_to_view(&mut self, height: f32) {
        self.view_height = height;
        self.scale *= height;
        let fit_rect = |rect: &mut [f32; 4], anchor| {
            let [x, y, r, t] = *rect;
            let place = fit_to_view(anchor, height);
            let [x, y] = place.to_screen([x, y]);
            let [r, t] = place.to_screen([r, t]);
            *rect = [x, y, r, t];
        };
        for (i, place) in self.places.iter_mut().enumerate() {
            let anchor = picture_of(piece_of(i)) as f32 * 0.5;
            place.to = fit_to_view(anchor, height).to_screen(place.to);
            place.scale *= height;
            if let Some(hit) = &mut self.hits[i] {
                fit_rect(&mut hit.shown, anchor);
            }
        }
        if let Art::Race(art) = &mut self.art {
            for (i, rect) in art.shown.iter_mut().enumerate() {
                fit_rect(rect, i as f32 * 0.5);
            }
            fit_rect(&mut art.apm.0, 0.5);
            art.apm.1 *= height;
        }
    }
}

pub unsafe fn fit_hud(
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    layout: Option<&mut Layout>,
    height: f32,
) {
    unsafe {
        let mut frame = FRAME.lock();
        let Frame { tags, placed, .. } = &mut *frame;
        placed.clear();
        placed.resize(usize::from((*commands).draw_command_count), false);
        if let Some(layout) = layout {
            layout.fit_to_view(height);
            // The split console transforms these draws together with their hit areas.
            for &(start, end, origin) in tags.iter() {
                if !matches!(origin, Origin::Tooltip) || tooltip_element().is_some() {
                    placed[usize::from(start)..usize::from(end)].fill(true);
                }
            }
        }
        let sort = addr_of_mut!((*commands).draw_sort_vector) as *mut scr::BwVector;
        let sorts =
            std::slice::from_raw_parts((*sort).data as *const scr::DrawSort, (*sort).length);
        for entry in sorts {
            let cmd = entry.command;
            if !(0x14..=0x1e).contains(&entry.layer)
                || (*cmd).render_target_id != 1
                || draws_offscreen(&*cmd)
                || (*cmd).used_vertex_count == 0
            {
                continue;
            }
            let index = (cmd as usize - (*commands).commands.as_ptr() as usize)
                / size_of::<scr::DrawCommand>();
            if placed.get(index).copied() != Some(false) {
                continue;
            }
            // Resource icons and text share the top right corner. Native modal dialogs
            // stay centered, including their clips.
            let first = ((*vertex_buf).buffer.data as *const u8)
                .add((*cmd).vertex_buffer_offset_bytes) as *const f32;
            let anchor = match entry.layer {
                // StatRes occupies the first 20 of the 480 dialog rows.
                0x16 if first.add(1).read_unaligned() > 0.95 => 1.0,
                // A watcher can keep the native minimap without the rest of the console.
                0x1a => 0.0,
                _ => 0.5,
            };
            move_draw(cmd, vertex_buf, &fit_to_view(anchor, height));
        }
    }
}

/// What the cursor mapping knows of the screen, as of the last frame drawn.
struct CursorMap {
    layout: Option<Layout>,
    height: f32,
    menu: bool,
    scaled: bool,
    /// The part of the game window's client area the game is shown in, in screen pixels: what the
    /// layout's shares of the screen are shares of.
    window: [i32; 4],
}

static CURSOR_MAP: Mutex<Option<CursorMap>> = Mutex::new(None);
/// Whether the position SC:R last read was moved into the console.
static MOVED: AtomicBool = AtomicBool::new(false);
/// Whether the cursor was over the console's clickable parts when SC:R last read it.
static OVER_PIECE: AtomicBool = AtomicBool::new(false);
/// What a held mouse button is bound to: 0 for nothing held, 1 for the game view, 2 + the element
/// for an element, and 2 + `ELEMENTS` for a race's art outside its windows. A drag stays with
/// whatever its button went down on.
static HELD: AtomicU8 = AtomicU8::new(0);
/// The element the cursor was last moved into, for the tooltip it brings up.
static LAST_ELEMENT: AtomicU8 = AtomicU8::new(u8::MAX);
/// Translation from a software cursor's native hotspot to its displayed position
/// after scaling its width for the screen.
static CURSOR_SHIFT: Mutex<[f32; 2]> = Mutex::new([0.0, 0.0]);

/// The part of a window's client area `[left, top, right, bottom]` that the game is shown in, given
/// the size of its UI target: the whole area, or with SD graphics or SC:R's pillarbox setting, the
/// 4:3 middle of a wider one.
fn shown_part([left, top, right, bottom]: [i32; 4], ui_size: [u32; 2]) -> [i32; 4] {
    if ui_size.contains(&0) {
        return [left, top, right, bottom];
    }
    let width = (right - left).max(0) as u32;
    let height = (bottom - top).max(0) as u32;
    let shown = draw_inject::shown_width(width, height, ui_size[0], ui_size[1]).min(width);
    let side = ((width - shown) / 2) as i32;
    [left + side, top, left + side + shown as i32, bottom]
}

/// Publishes the layout the cursor is mapped through, or that there is none. `ui_size` is the size
/// of the game's UI target, which has the shape of the part of the window the game is shown in.
pub fn set_cursor_layout(
    layout: Option<Layout>,
    ui_size: [u32; 2],
    height: f32,
    menu: bool,
    scaled: bool,
) {
    let window = crate::forge::game_window_handle()
        .and_then(crate::forge::window_client_screen_rect)
        .map(|r| {
            let full = [r.left, r.top, r.right, r.bottom];
            if height < 1.0 {
                full
            } else {
                shown_part(full, ui_size)
            }
        });
    let split = layout.is_some();
    let map = window
        .filter(|_| split || height < 1.0)
        .map(|window| CursorMap {
            layout,
            window,
            height,
            menu,
            scaled,
        });
    ACTIVE.store(split && map.is_some(), Ordering::Relaxed);
    if !split || map.is_none() {
        MOVED.store(false, Ordering::Relaxed);
        OVER_PIECE.store(false, Ordering::Relaxed);
        HELD.store(0, Ordering::Relaxed);
    }
    *CURSOR_MAP.lock() = map;
}

/// The layout the console was last split by, while it is split.
pub fn current_layout() -> Option<Layout> {
    CURSOR_MAP
        .lock()
        .as_ref()
        .and_then(|map| map.layout.clone())
}

pub fn current_view_height() -> f32 {
    CURSOR_MAP.lock().as_ref().map_or(1.0, |map| map.height)
}

/// Whether SC:R last read the cursor as being over the console's controls, which is when the
/// console's dialogs take pointer events.
pub fn cursor_in_console() -> bool {
    MOVED.load(Ordering::Relaxed)
}

/// Whether the cursor is over the console as shown, which the console's hit test answers with.
pub fn cursor_over_piece() -> bool {
    OVER_PIECE.load(Ordering::Relaxed)
}

/// The element the cursor was last moved into, which its tooltip is shown by.
pub fn tooltip_element() -> Option<usize> {
    let element = usize::from(LAST_ELEMENT.load(Ordering::Relaxed));
    (element < ELEMENTS).then_some(element)
}

fn mouse_held() -> bool {
    use winapi::um::winuser::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON};
    [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
        .iter()
        .any(|&key| unsafe { GetAsyncKeyState(key) } as u16 & 0x8000 != 0)
}

/// Translate a position on the display to native dialog coordinates. Over the game
/// view, preserve the last row for edge scrolling and project other rows onto the map.
pub fn map_cursor(x: &mut i32, y: &mut i32) {
    let map = CURSOR_MAP.lock();
    let Some(map) = map.as_ref() else {
        return;
    };
    let [left, top, right, bottom] = map.window;
    let (w, h) = ((right - left) as f32, (bottom - top) as f32);
    if w <= 0.0 || h <= 0.0 {
        return;
    }
    let (w, h, left, top) = if map.scaled && map.height < 1.0 {
        let size = (480.0_f32 * 16.0 / 9.0).round();
        (
            size,
            480.0,
            left + ((w - size) * 0.5) as i32,
            top + ((h - 480.0) * 0.5) as i32,
        )
    } else {
        (w, h, left, top)
    };
    let at = [(*x - left) as f32 / w, 1.0 - (*y - top) as f32 / h];
    let view = [at[0], 1.0 - (1.0 - at[1]) * map.height];
    let under = map.layout.as_ref().and_then(|layout| layout.hit_at(view));
    OVER_PIECE.store(under.is_some(), Ordering::Relaxed);
    let bound = |hit: Option<Hit>| match hit {
        None => 1,
        Some(Hit::Element(element)) => 2 + element as u8,
        Some(Hit::Art) => 2 + ELEMENTS as u8,
    };
    let hit = if mouse_held() {
        match HELD.load(Ordering::Relaxed) {
            0 => {
                HELD.store(bound(under), Ordering::Relaxed);
                under
            }
            1 => None,
            held => match usize::from(held - 2) {
                ELEMENTS => Some(Hit::Art),
                element => Some(Hit::Element(element)),
            },
        }
    } else {
        HELD.store(0, Ordering::Relaxed);
        under
    };
    MOVED.store(hit.is_some(), Ordering::Relaxed);
    if let Some(Hit::Element(element)) = hit {
        LAST_ELEMENT.store(element as u8, Ordering::Relaxed);
    }
    let [cx, cy] = if let (Some(hit), Some(layout)) = (hit, &map.layout) {
        layout.to_console_hit(hit, view)
    } else if map.height < 1.0 && map.menu {
        [(at[0] - 0.5) / map.height + 0.5, at[1]]
    } else if map.height < 1.0 {
        if at[1] <= 1.01 / h { at } else { view }
    } else {
        *CURSOR_SHIFT.lock() = [0.0, 0.0];
        return;
    };
    *CURSOR_SHIFT.lock() = [cx * map.height - at[0], cy - at[1]];
    let fraction = if map.scaled { 1.0 } else { map.height };
    *x = left + ((0.5 + (cx - 0.5) * fraction) * w).round() as i32;
    *y = top + ((1.0 - cy) * h).round() as i32;
}

/// Moves the cursor the game draws itself, queued as the draws `range`, from where the game has it
/// back to where the cursor is shown.
pub unsafe fn place_software_cursor(
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    range: std::ops::Range<u16>,
) {
    unsafe {
        let height = current_view_height();
        if height == 1.0 && (!active() || !cursor_in_console()) {
            return;
        }
        let [dx, dy] = *CURSOR_SHIFT.lock();
        for index in range {
            let command = addr_of_mut!((*commands).commands[index as usize]);
            if let Some(vertices) = Vertices::of(&*command, vertex_buf) {
                for p in vertices.positions() {
                    *p = [(*p)[0] * height - dx, (*p)[1] - dy];
                }
            }
        }
    }
}

/// The dialogs whose pointer events the split console keeps from the game while the cursor isn't
/// over one of the console's controls: those of the console, and those covering its art.
pub fn holds_back_pointer(dialog_name: &str) -> bool {
    active()
        && !cursor_in_console()
        && (dialog_piece(dialog_name).is_some() || dialog_name == FLUFF_DIALOG)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(left: i16, top: i16, right: i16, bottom: i16) -> bw::Rect {
        bw::Rect {
            left,
            top,
            right,
            bottom,
        }
    }

    /// The console as SC:R lays it out at 16:9.
    fn areas() -> Areas {
        let button = |i: usize| {
            let (x, y) = (708 + [9, 55, 101][i % 3], 354 + [4, 44, 84][i / 3]);
            Some(rect(x, y, x + 35, y + 33))
        };
        Areas {
            minimap: Some(rect(0, 315, 137, 479)),
            status: Some(rect(244, 388, 513, 479)),
            portrait: Some(rect(620, 388, 707, 479)),
            commands: Some(rect(708, 354, 851, 479)),
            minimap_view: Some(rect(6, 348, 134, 476)),
            minimap_buttons: [Some(rect(3, 320, 66, 343)), Some(rect(76, 320, 127, 343))],
            portrait_view: Some(rect(625, 410, 684, 465)),
            menu: Some(rect(628, 388, 691, 407)),
            buttons: std::array::from_fn(button),
            fluff: Some(rect(244, 354, 601, 387)),
        }
    }

    fn center(r: bw::Rect, ui_width: f32) -> [f32; 2] {
        [
            (f32::from(r.left) + f32::from(r.right)) / 2.0 / ui_width,
            1.0 - (f32::from(r.top) + f32::from(r.bottom)) / 2.0 / 480.0,
        ]
    }

    #[test]
    fn pieces_stay_apart_and_map_back_to_the_console() {
        for race in [Race::Zerg, Race::Terran, Race::Protoss] {
            for percent in [50, 70, 100] {
                let layout = layout(race, percent, 853.3, &areas(), None).unwrap();
                let Art::Native { pieces, .. } = &layout.art else {
                    panic!("the console's own art");
                };
                let solids: Vec<_> = (0..PIECES).map(|p| layout.solid(p)).collect();
                assert!(solids[MINIMAP][1] < solids[STATUS][0]);
                assert!(solids[PORTRAIT][1] < solids[COMMANDS][0]);
                assert!((solids[COMMANDS][1] - 1.0).abs() < 1e-5);
                assert_eq!(solids[MINIMAP][0], 0.0);
                for (piece, p) in pieces.iter().enumerate() {
                    let point = [(p.src[0] + p.src[1]) / 2.0, 0.1];
                    let shown = layout.to_screen(piece, point);
                    assert_eq!(layout.hit_at(shown), Some(Hit::Element(piece)));
                    let back = layout.to_console(piece, shown);
                    assert!((back[0] - point[0]).abs() < 1e-5 && (back[1] - point[1]).abs() < 1e-5);
                }
            }
        }
    }

    #[test]
    fn only_wider_hd_displays_change_projection() {
        let target = |x, width, height| scr::RenderTarget {
            x,
            y: 0,
            width,
            height,
            attachments: 0,
            unk14: [0; 2],
            backend_target: std::ptr::null_mut(),
        };
        let hd = target(0, 3412, 1920);
        let wide = target(440, 3440, 1440);
        assert_eq!(view_height(&wide, &hd), 2560.0 / 3440.0);
        assert_eq!(view_height(&target(1280, 5120, 1440), &hd), 0.5);
        assert_eq!(view_height(&target(0, 2560, 1440), &hd), 1.0);
        assert_eq!(view_height(&wide, &target(0, 2560, 1920)), 1.0);
        assert_eq!(view_height(&target(0, 3440, 1440), &hd), 1.0);
        assert_eq!(view_height(&target(440, 0, 0), &hd), 1.0);
    }

    #[test]
    fn ultrawide_hud_keeps_native_height_and_projects_button_hits() {
        let areas = areas();
        let ui = [3412, 1920];
        let width = 480.0 * ui[0] as f32 / ui[1] as f32;
        for height in [1600.0 / 2150.0, 0.5] {
            for race in [Race::Zerg, Race::Terran, Race::Protoss] {
                for percent in [50, 70, 100] {
                    let mut layout =
                        race_layout(race, percent, ui, &areas, &[None; ELEMENTS]).unwrap();
                    let native = layout.art_top(MINIMAP);
                    layout.fit_to_view(height);
                    assert!((layout.art_top(MINIMAP) - native).abs() < 1e-5);
                    assert_eq!(layout.solid(MINIMAP)[0], 0.0);
                    assert!((layout.solid(COMMANDS)[1] - 1.0).abs() < 1e-5);
                    for (i, button) in areas.buttons.iter().enumerate() {
                        let source = center(button.unwrap(), width);
                        let shown = layout.to_screen(COMMAND_BUTTONS + i, source);
                        assert!(shown[1] >= 1.0 - height);
                        let hit = layout.hit_at(shown).unwrap();
                        assert_eq!(hit, Hit::Element(COMMAND_BUTTONS + i));
                        let at = layout.to_console_hit(hit, shown);
                        assert!(
                            (at[0] - source[0]).abs() < 1e-5 && (at[1] - source[1]).abs() < 1e-5
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn a_narrow_screen_shrinks_the_console_to_fit() {
        let mut areas = areas();
        // 4:3, where the command card's dialog ends at 640.
        areas.commands = areas.commands.map(|r| bw::Rect {
            left: 495,
            right: 638,
            ..r
        });
        areas.portrait = areas.portrait.map(|r| bw::Rect {
            left: 407,
            right: 494,
            ..r
        });
        let layout = layout(Race::Zerg, 100, 640.0, &areas, None).unwrap();
        assert!(layout.scale < 1.0);
        assert!(layout.solid(MINIMAP)[1] < layout.solid(STATUS)[0]);
        assert!(layout.solid(PORTRAIT)[1] < layout.solid(COMMANDS)[0]);
    }

    #[test]
    fn a_race_s_art_holds_every_control_in_its_window() {
        let areas = areas();
        for race in [Race::Zerg, Race::Terran, Race::Protoss] {
            for (target, percent) in [([1920, 1080], 70), ([2560, 1440], 50), ([3840, 2160], 100)] {
                let layout = race_layout(race, percent, target, &areas, &[None; ELEMENTS]).unwrap();
                let Art::Race(art) = &layout.art else {
                    panic!("the race's art");
                };
                let ui_width = 480.0 * target[0] as f32 / target[1] as f32;
                // The pictures run along the bottom, apart, from one edge to the other.
                assert_eq!(art.shown[0][0], 0.0);
                assert!((art.shown[2][2] - 1.0).abs() < 1e-5);
                assert!(art.shown[0][2] < art.shown[1][0] && art.shown[1][2] < art.shown[2][0]);
                // The minimap is shown at the size asked for, unless the screen is too narrow for
                // the art at that size.
                let asked = f32::from(percent) / 100.0;
                assert!(layout.scale <= asked + 1e-4);
                if percent <= 70 {
                    assert!((layout.scale - asked).abs() < 1e-3);
                }
                assert!((layout.places[MINIMAP].scale - layout.scale).abs() < 0.02);
                // Each control is shown inside its picture, and a click on its middle reaches it.
                let mut controls = vec![
                    (MINIMAP, areas.minimap_view.unwrap()),
                    (STATUS, areas.status.unwrap()),
                    (PORTRAIT, areas.portrait_view.unwrap()),
                    (MENU, areas.menu.unwrap()),
                    (MINIMAP_BUTTONS[0], areas.minimap_buttons[0].unwrap()),
                    (MINIMAP_BUTTONS[1], areas.minimap_buttons[1].unwrap()),
                ];
                for (i, button) in areas.buttons.iter().enumerate() {
                    controls.push((COMMAND_BUTTONS + i, button.unwrap()));
                }
                for (element, area) in controls {
                    let point = center(area, ui_width);
                    let shown = layout.to_screen(element, point);
                    let picture = art.shown[picture_of(piece_of(element))];
                    assert!(
                        (picture[0]..picture[2]).contains(&shown[0])
                            && (picture[1]..picture[3]).contains(&shown[1]),
                        "{race:?} element {element} at {shown:?}, picture {picture:?}"
                    );
                    let hit = layout.hit_at(shown);
                    assert_eq!(
                        hit,
                        Some(Hit::Element(element)),
                        "{race:?} element {element}"
                    );
                    let back = layout.to_console_hit(hit.unwrap(), shown);
                    assert!((back[0] - point[0]).abs() < 1e-4 && (back[1] - point[1]).abs() < 1e-4);
                }
                // The status panel isn't shown smaller than the minimap's size.
                assert!(layout.places[STATUS].scale >= layout.places[MINIMAP].scale * 0.99);
                // Above the art, the game view takes the click.
                assert_eq!(layout.hit_at([0.5, 0.99]), None);
            }
        }
    }

    #[test]
    fn offset_button_art_is_centered_and_clickable_across_its_bounds() {
        let mut areas = areas();
        let [width, height] = [2560, 1440];
        let ui_width = 480.0 * width as f32 / height as f32;
        let mut draws = [None; ELEMENTS];
        let mut buttons = Vec::new();
        for (i, button) in areas.buttons.iter_mut().enumerate() {
            let art = button.unwrap();
            *button = Some(rect(
                art.left - 5,
                art.top + 3,
                art.right - 5,
                art.bottom + 3,
            ));
            buttons.push((COMMAND_BUTTONS + i, art, 2, i));
        }
        buttons.push((MINIMAP_BUTTONS[0], rect(7, 318, 63, 341), 0, 0));
        buttons.push((MINIMAP_BUTTONS[1], rect(70, 316, 126, 339), 0, 1));
        for &(element, art, _, _) in &buttons {
            draws[element] = Some([
                f32::from(art.left) / ui_width,
                1.0 - f32::from(art.bottom) / 480.0,
                f32::from(art.right) / ui_width,
                1.0 - f32::from(art.top) / 480.0,
            ]);
        }
        for race in [Race::Zerg, Race::Terran, Race::Protoss] {
            let skin = hud_skin::skin(race);
            for percent in [50, 70, 100] {
                let layout = race_layout(race, percent, [width, height], &areas, &draws).unwrap();
                let Art::Race(race_art) = &layout.art else {
                    panic!("the race's art");
                };
                for &(element, art, picture, i) in &buttons {
                    let [x0, y0, x1, y1] = race_art.shown[picture];
                    let [w, h] = skin.pictures[picture].size.map(|v| v as f32);
                    let [l, t, r, b] = if picture == 0 {
                        skin.windows.minimap_buttons[i]
                    } else {
                        skin.windows.wells[i]
                    };
                    let [x, y] = layout.to_screen(element, center(art, ui_width));
                    assert!((x - (x0 + (x1 - x0) * (l + r) / (2.0 * w))).abs() < 1e-5);
                    assert!((y - (y1 - (y1 - y0) * (t + b) / (2.0 * h))).abs() < 1e-5);

                    let hit_area = layout.hits[element].unwrap();
                    let [l, b, r, t] = hit_area.shown;
                    for fraction in [0.02, 0.5, 0.98] {
                        let point = [l + fraction * (r - l), b + fraction * (t - b)];
                        let hit = layout.hit_at(point).unwrap();
                        assert_eq!(hit, Hit::Element(element));
                        let [x, y] = layout.to_console_hit(hit, point);
                        let [l, b, r, t] = hit_area.console;
                        assert!((l..r).contains(&x) && (b..t).contains(&y));
                    }
                }
            }
        }
    }

    #[test]
    fn a_click_on_the_art_between_windows_goes_nowhere() {
        let areas = areas();
        let layout =
            race_layout(Race::Terran, 70, [2560, 1440], &areas, &[None; ELEMENTS]).unwrap();
        let Art::Race(art) = &layout.art else {
            panic!("the race's art");
        };
        // The command card's picture, between its first two wells.
        let well = |i: usize| layout.hits[COMMAND_BUTTONS + i].unwrap().shown;
        let between = [
            (well(0)[2] + well(1)[0]) / 2.0,
            (well(0)[1] + well(0)[3]) / 2.0,
        ];
        assert_eq!(layout.hit_at(between), Some(Hit::Art));
        assert_eq!(layout.to_console_hit(Hit::Art, between), art.dead);
    }

    #[test]
    fn the_cursor_is_mapped_across_only_the_part_the_game_is_shown_in() {
        // A 16:9 UI fills a 16:9 window, wherever the window is.
        assert_eq!(
            shown_part([0, 0, 1920, 1080], [1706, 960]),
            [0, 0, 1920, 1080]
        );
        assert_eq!(
            shown_part([100, 50, 1700, 950], [1706, 960]),
            [100, 50, 1700, 950]
        );
        // SD graphics or the pillarbox setting: a 4:3 UI in the middle of a 16:9 window.
        assert_eq!(
            shown_part([0, 0, 1920, 1080], [1280, 960]),
            [240, 0, 1680, 1080]
        );
        assert_eq!(
            shown_part([100, 50, 1700, 950], [1280, 960]),
            [300, 50, 1500, 950]
        );
        // A window no wider than the UI is shown whole.
        assert_eq!(
            shown_part([0, 0, 1280, 1024], [1280, 960]),
            [0, 0, 1280, 1024]
        );
        // No UI target yet: the whole window, never an inside-out rect.
        assert_eq!(shown_part([0, 0, 1920, 1080], [0, 0]), [0, 0, 1920, 1080]);
    }
}
