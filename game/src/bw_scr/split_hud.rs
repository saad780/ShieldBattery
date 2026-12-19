//! The split console: SC:R's own console for the player's race, scaled down and cut into pieces
//! along the bottom of the screen, with the game view running underneath and between them.
//!
//! The game keeps laying out, drawing and hit testing its console where it always has. Each frame
//! the draws the console queued are moved into its pieces ([`transform_draws`]), and the cursor
//! position SC:R reads while the cursor is over a piece is moved back to where the game has that
//! part of the console ([`map_cursor`]), so a click lands on the control drawn under it. A click
//! anywhere else is kept from the console's dialogs and goes to the game view.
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
use super::{console, scr};
use crate::bw;

/// The pieces, left to right: the minimap, the status panel, the portrait and the command card.
pub const MINIMAP: usize = 0;
pub const STATUS: usize = 1;
pub const PORTRAIT: usize = 2;
pub const COMMANDS: usize = 3;
const PIECES: usize = 4;

/// How wide the art fades out where a piece is cut out of it, in dialog units.
const FADE_UNITS: f32 = 14.0;

/// The smallest and largest console sizes, in percent of SC:R's own.
pub const SCALE_PERCENT: std::ops::RangeInclusive<u8> = 50..=100;
pub const DEFAULT_SCALE_PERCENT: u8 = 70;

/// The console's dialogs that a piece holds, and the dialogs that only cover parts of its art so
/// that clicks there don't reach the game view.
const FLUFF_DIALOG: &str = "StatFluf";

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

/// One piece: a span of the console as the game lays it out, and where that span is shown.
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

#[derive(Clone, Debug, PartialEq)]
pub struct Layout {
    pub scale: f32,
    pub pieces: [Piece; PIECES],
    /// How wide the art's fade is at a cut edge, as the game lays the console out.
    pub fade: f32,
}

impl Layout {
    /// Where a point of the game's console is shown.
    pub fn to_screen(&self, piece: usize, [x, y]: [f32; 2]) -> [f32; 2] {
        let p = &self.pieces[piece];
        [p.dest + (x - p.src[0]) * self.scale, y * self.scale]
    }

    /// Where the game has a point shown in a piece.
    pub fn to_console(&self, piece: usize, [x, y]: [f32; 2]) -> [f32; 2] {
        let p = &self.pieces[piece];
        [p.src[0] + (x - p.dest) / self.scale, y / self.scale]
    }

    /// The part of a piece that takes clicks, as shown: `[left, right, top]`.
    pub fn solid(&self, piece: usize) -> [f32; 3] {
        let p = &self.pieces[piece];
        let [left, top] = self.to_screen(piece, [p.src[0], p.solid_top]);
        let [right, _] = self.to_screen(piece, [p.src[1], 0.0]);
        [left, right, top]
    }

    /// The piece whose clickable part is under a point on screen.
    pub fn piece_at(&self, [x, y]: [f32; 2]) -> Option<usize> {
        (0..PIECES).find(|&piece| {
            let [left, right, top] = self.solid(piece);
            (left..right).contains(&x) && (0.0..top).contains(&y)
        })
    }
}

/// The console dialogs' areas, in dialog units.
#[derive(Clone, Copy, Debug, Default)]
pub struct Areas {
    pub minimap: Option<bw::Rect>,
    pub status: Option<bw::Rect>,
    /// The portrait and the menu button above it, together.
    pub portrait: Option<bw::Rect>,
    pub commands: Option<bw::Rect>,
}

impl Areas {
    pub unsafe fn read(first_dialog: Option<Dialog>) -> Areas {
        let mut areas = Areas::default();
        for dialog in bw::iter_dialogs(first_dialog) {
            let control = dialog.as_control();
            let area = unsafe { (**dialog).control.area };
            match control.string() {
                console::MINIMAP_DIALOG => areas.minimap = Some(area),
                "StatData" => areas.status = Some(area),
                "StatPort" | "Stat_F10" => {
                    areas.portrait = Some(match areas.portrait {
                        Some(r) => bw::Rect {
                            left: r.left.min(area.left),
                            top: r.top.min(area.top),
                            right: r.right.max(area.right),
                            bottom: r.bottom.max(area.bottom),
                        },
                        None => area,
                    })
                }
                console::COMMAND_PANEL_DIALOG => areas.commands = Some(area),
                _ => (),
            }
        }
        areas
    }
}

/// Lays the pieces out. `ui_width` is the UI's width in dialog units, `status_art` the span of the
/// status panel's own art (the game draws it as one picture of its own), when it was drawn.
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
    let pieces = std::array::from_fn(|i| Piece {
        src: src[i],
        dest: dest[i],
        solid_top: solid_top[i],
        fades: fades[i],
    });
    Some(Layout {
        scale,
        pieces,
        fade: across(FADE_UNITS),
    })
}

/// Whether the player splits the console, and its size in percent, as they last left them.
static PREFS: Mutex<(bool, u8)> = Mutex::new((true, DEFAULT_SCALE_PERCENT));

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
}

/// The player's choice, for a new game's controls to start from.
pub fn saved_prefs() -> (bool, u8) {
    *PREFS.lock()
}

/// Keeps the player's choice for the games after this one.
pub fn save_prefs(on: bool, size: u8) {
    let mut prefs = PREFS.lock();
    if *prefs == (on, size) {
        return;
    }
    *prefs = (on, size);
    let mut saved = crate::app_messages::SettingsChanged::default();
    saved.local.insert("splitConsoleOn".into(), on.into());
    saved.local.insert("splitConsoleSize".into(), size.into());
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

/// What queued a range of draws.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Origin {
    /// The console's art, which runs under several pieces.
    Art,
    /// A console dialog or one of its controls, which is in one piece.
    Piece(usize),
    /// The tooltip, shown next to whatever control the cursor is over.
    Tooltip,
}

type ControlDrawFn =
    unsafe extern "C" fn(*mut bw::Control, i32, i32, *const bw::Rect, *const bw::Rect);
type LayerDrawFn = unsafe extern "C" fn(usize, usize, *mut std::ffi::c_void, *const bw::Rect, u32);

struct Frame {
    /// Draw command ranges, `start..end` in the commands array, and what queued them.
    tags: Vec<(u16, u16, Origin)>,
    /// The draw function each wrapped control had, by control address, and its piece.
    controls: HashMap<usize, (usize, usize)>,
    /// The tooltip layer's own draw function.
    tooltip_draw: Option<LayerDrawFn>,
}

static FRAME: LazyLock<Mutex<Frame>> = LazyLock::new(|| {
    Mutex::new(Frame {
        tags: Vec::new(),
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
            let Some(piece) = dialog_piece(dialog.as_control().string()) else {
                continue;
            };
            let controls =
                std::iter::once(*dialog.as_control()).chain(dialog.children().map(|c| *c));
            for control in controls {
                let wrapper: ControlDrawFn = draw_control;
                if let Some(draw) = (*control).draw
                    && draw as usize != wrapper as usize
                {
                    frame
                        .controls
                        .insert(control as usize, (draw as usize, piece));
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
        let Some((draw, piece)) = FRAME.lock().controls.get(&(ctrl as usize)).copied() else {
            return;
        };
        let draw: ControlDrawFn = std::mem::transmute(draw);
        let start = command_count();
        draw(ctrl, x, y, clip, area);
        tag(start, command_count(), Origin::Piece(piece));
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

/// Moves every console draw queued this frame into its piece. Art that runs under more than one
/// piece is drawn once for each, clipped to the piece; art under none of them isn't drawn.
pub unsafe fn transform_draws(
    layout: &Layout,
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    ui_target_id: u32,
    tooltip_piece: Option<usize>,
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
                let piece = match origin {
                    Origin::Piece(piece) => piece,
                    Origin::Tooltip => match tooltip_piece {
                        Some(piece) => piece,
                        None => continue,
                    },
                    Origin::Art => {
                        art.push(index);
                        continue;
                    }
                };
                let Some(vertices) = Vertices::of(&*command, vertex_buf) else {
                    warn_once!(
                        "Split console: no vertex layout for shader {}",
                        (*command).shader_id
                    );
                    continue;
                };
                for p in vertices.positions() {
                    *p = layout.to_screen(piece, *p);
                }
                if let Some(rect) = scissor(&mut *command) {
                    let [x, y, w, h] = *rect;
                    let [x2, y2] = layout.to_screen(piece, [x, y]);
                    *rect = [x2, y2, w * layout.scale, h * layout.scale];
                }
            }
        }
        for index in art {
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
            for (piece, p) in layout.pieces.iter().enumerate() {
                let span = [visible[0].max(p.src[0]), visible[1].min(p.src[1])];
                if span[1] - span[0] <= 0.0005 {
                    continue;
                }
                // Faded where the piece's edge cuts through this art.
                let fade_left = p.fades[0] && quad.is_some() && span[0] > visible[0] + 0.0005;
                let fade_right = p.fades[1] && quad.is_some() && span[1] < visible[1] - 0.0005;
                let solid = [
                    span[0] + if fade_left { layout.fade } else { 0.0 },
                    span[1] - if fade_right { layout.fade } else { 0.0 },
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

/// What the cursor mapping knows of the screen, as of the last frame drawn.
struct CursorMap {
    layout: Layout,
    /// The game window's client area, in screen pixels.
    window: [i32; 4],
}

static CURSOR_MAP: Mutex<Option<CursorMap>> = Mutex::new(None);
/// Whether the position SC:R last read was moved into the console.
static MOVED: AtomicBool = AtomicBool::new(false);
/// Whether the cursor was over a piece's clickable part when SC:R last read it.
static OVER_PIECE: AtomicBool = AtomicBool::new(false);
/// What a held mouse button is bound to: 0 for nothing held, 1 for the game view, 2 + the piece
/// for a piece. A drag stays with whatever its button went down on.
static HELD: AtomicU8 = AtomicU8::new(0);
/// The piece the cursor was last moved into, for the tooltip it brings up.
static LAST_PIECE: AtomicU8 = AtomicU8::new(u8::MAX);
/// How far the position SC:R last read was moved, in shares of the screen, from where the cursor
/// is shown to where the game has it: what a cursor the game draws itself is moved back by.
static CURSOR_SHIFT: Mutex<[f32; 2]> = Mutex::new([0.0, 0.0]);

/// Publishes the layout the cursor is mapped through, or that there is none.
pub fn set_cursor_layout(layout: Option<Layout>) {
    let window = crate::forge::game_window_handle()
        .and_then(crate::forge::window_client_screen_rect)
        .map(|r| [r.left, r.top, r.right, r.bottom]);
    let map = layout
        .zip(window)
        .map(|(layout, window)| CursorMap { layout, window });
    ACTIVE.store(map.is_some(), Ordering::Relaxed);
    if map.is_none() {
        MOVED.store(false, Ordering::Relaxed);
        OVER_PIECE.store(false, Ordering::Relaxed);
        HELD.store(0, Ordering::Relaxed);
    }
    *CURSOR_MAP.lock() = map;
}

/// The layout the console was last split by, while it is split.
pub fn current_layout() -> Option<Layout> {
    CURSOR_MAP.lock().as_ref().map(|map| map.layout.clone())
}

/// Whether SC:R last read the cursor as being over the console's controls, which is when the
/// console's dialogs take pointer events.
pub fn cursor_in_console() -> bool {
    MOVED.load(Ordering::Relaxed)
}

/// Whether the cursor is over one of the pieces, which the console's hit test answers with.
pub fn cursor_over_piece() -> bool {
    OVER_PIECE.load(Ordering::Relaxed)
}

/// The piece the cursor was last moved into, which its tooltip is shown by.
pub fn tooltip_piece() -> Option<usize> {
    let piece = LAST_PIECE.load(Ordering::Relaxed);
    (usize::from(piece) < PIECES).then_some(usize::from(piece))
}

fn mouse_held() -> bool {
    use winapi::um::winuser::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON};
    [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON]
        .iter()
        .any(|&key| unsafe { GetAsyncKeyState(key) } as u16 & 0x8000 != 0)
}

/// Moves a cursor position SC:R reads, in screen pixels, from a piece to where the game has that
/// part of the console. Positions anywhere else are left alone.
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
    let at = [(*x - left) as f32 / w, 1.0 - (*y - top) as f32 / h];
    let under = map.layout.piece_at(at);
    OVER_PIECE.store(under.is_some(), Ordering::Relaxed);
    let bound = |piece: Option<usize>| piece.map_or(1, |p| 2 + p as u8);
    let piece = if mouse_held() {
        match HELD.load(Ordering::Relaxed) {
            0 => {
                HELD.store(bound(under), Ordering::Relaxed);
                under
            }
            1 => None,
            held => Some(usize::from(held - 2)),
        }
    } else {
        HELD.store(0, Ordering::Relaxed);
        under
    };
    MOVED.store(piece.is_some(), Ordering::Relaxed);
    let Some(piece) = piece else {
        *CURSOR_SHIFT.lock() = [0.0, 0.0];
        return;
    };
    LAST_PIECE.store(piece as u8, Ordering::Relaxed);
    let [cx, cy] = map.layout.to_console(piece, at);
    *CURSOR_SHIFT.lock() = [cx - at[0], cy - at[1]];
    *x = left + (cx * w).round() as i32;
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
        if !active() || !cursor_in_console() {
            return;
        }
        let [dx, dy] = *CURSOR_SHIFT.lock();
        for index in range {
            let command = addr_of_mut!((*commands).commands[index as usize]);
            if let Some(vertices) = Vertices::of(&*command, vertex_buf) {
                for p in vertices.positions() {
                    *p = [(*p)[0] - dx, (*p)[1] - dy];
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

    fn areas() -> Areas {
        let rect = |left, top, right, bottom| {
            Some(bw::Rect {
                left,
                top,
                right,
                bottom,
            })
        };
        Areas {
            minimap: rect(0, 315, 137, 479),
            status: rect(244, 388, 513, 479),
            portrait: rect(620, 388, 707, 479),
            commands: rect(708, 354, 851, 479),
        }
    }

    #[test]
    fn pieces_stay_apart_and_map_back_to_the_console() {
        for race in [Race::Zerg, Race::Terran, Race::Protoss] {
            for percent in [50, 70, 100] {
                let layout = layout(race, percent, 853.3, &areas(), None).unwrap();
                let solids: Vec<_> = (0..PIECES).map(|p| layout.solid(p)).collect();
                assert!(solids[MINIMAP][1] < solids[STATUS][0]);
                assert!(solids[PORTRAIT][1] < solids[COMMANDS][0]);
                assert!((solids[COMMANDS][1] - 1.0).abs() < 1e-5);
                assert_eq!(solids[MINIMAP][0], 0.0);
                for piece in 0..PIECES {
                    let point = [
                        (layout.pieces[piece].src[0] + layout.pieces[piece].src[1]) / 2.0,
                        0.1,
                    ];
                    let shown = layout.to_screen(piece, point);
                    assert_eq!(layout.piece_at(shown), Some(piece));
                    let back = layout.to_console(piece, shown);
                    assert!((back[0] - point[0]).abs() < 1e-5 && (back[1] - point[1]).abs() < 1e-5);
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
}
