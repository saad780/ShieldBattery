//! Debug builds only: writes the draws queued along the bottom of the screen to a file, so the
//! console can be studied on a running game. Set `UNSPIRE_HUD_DUMP` to a directory; every time a
//! file named `dump-now` appears there, a frame's draws are written to `hud-dump-<n>.txt` beside
//! it, as they are after the split console has moved them.

use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::LazyLock;
use std::sync::atomic::{AtomicU32, Ordering};

use parking_lot::Mutex;

use bw_dat::dialog::Dialog;

use super::{console, scr};
use crate::bw;

struct Probe {
    dir: Option<PathBuf>,
    dumps: u32,
}

static PROBE: LazyLock<Mutex<Probe>> = LazyLock::new(|| {
    Mutex::new(Probe {
        dir: std::env::var_os("UNSPIRE_HUD_DUMP").map(PathBuf::from),
        dumps: 0,
    })
});

static FRAME: AtomicU32 = AtomicU32::new(0);

/// Writes this frame's draws when a dump was asked for.
pub unsafe fn after_draw(
    first_dialog: Option<Dialog>,
    commands: *mut scr::DrawCommands,
    vertex_buf: *mut scr::VertexBuffer,
    ui_target: *mut scr::RenderTarget,
) {
    unsafe {
        if !FRAME.fetch_add(1, Ordering::Relaxed).is_multiple_of(20) {
            return;
        }
        let mut probe = PROBE.lock();
        let Some(dir) = probe.dir.clone() else {
            return;
        };
        let trigger = dir.join("dump-now");
        if !trigger.exists() {
            return;
        }
        let _ = std::fs::remove_file(&trigger);
        probe.dumps += 1;
        let mut out = String::new();
        let t = &*ui_target;
        let _ = writeln!(
            out,
            "ui target x{} y{} {}x{} count {}",
            t.x,
            t.y,
            t.width,
            t.height,
            (*commands).draw_command_count
        );
        for dialog in bw::iter_dialogs(first_dialog) {
            let control = dialog.as_control();
            let a = (**dialog).control.area;
            let _ = writeln!(
                out,
                "dialog {:?} flags {:x} area[{},{},{},{}]",
                control.string(),
                (**dialog).control.flags,
                a.left,
                a.top,
                a.right,
                a.bottom
            );
            if console::CONSOLE_DIALOGS.contains(&control.string()) {
                for child in dialog.children() {
                    let a = (**child).area;
                    let _ = writeln!(
                        out,
                        "  child #{} ty{} flags {:x} area[{},{},{},{}] {:?}",
                        child.id(),
                        child.control_type(),
                        (**child).flags,
                        a.left,
                        a.top,
                        a.right,
                        a.bottom,
                        child.string()
                    );
                }
            }
        }
        let draw_sort = std::ptr::addr_of_mut!((*commands).draw_sort_vector) as *mut scr::BwVector;
        let sorts = std::slice::from_raw_parts(
            (*draw_sort).data as *const scr::DrawSort,
            (*draw_sort).length,
        );
        let base = (*commands).commands.as_ptr();
        let vertices = (*vertex_buf).buffer.data as *const u8;
        let mut order: Vec<&scr::DrawSort> = sorts.iter().collect();
        order.sort_by_key(|s| (s.layer, s.index));
        for sort in order {
            let index = (sort.command as usize - base as usize) / size_of::<scr::DrawCommand>();
            let index = index as u16;
            let command = &*sort.command;
            let at = vertices.add(command.vertex_buffer_offset_bytes) as *const f32;
            let first = if command.used_vertex_count > 0 {
                [at.read_unaligned(), at.add(1).read_unaligned()]
            } else {
                [f32::NAN; 2]
            };
            if !(command.render_target_id <= 1 && first[1] < 0.5) {
                let _ = writeln!(
                    out,
                    "other {index} layer {:x}.{} rt{} sh{} v{} first {:.3},{:.3}",
                    sort.layer,
                    sort.index,
                    command.render_target_id,
                    command.shader_id,
                    command.used_vertex_count,
                    first[0],
                    first[1],
                );
                continue;
            }
            let _ = writeln!(
                out,
                "cmd {index} layer {:x}.{} rt{} sh{} mode{} blend{} tex[{:x},{:x},{:x}] v{}/{} vb{} ib{}",
                sort.layer,
                sort.index,
                command.render_target_id,
                command.shader_id,
                command.draw_mode,
                command.blend_mode,
                command.texture_ids[0],
                command.texture_ids[1],
                command.texture_ids[2],
                command.used_vertex_count,
                command.allocated_vertex_count,
                command.vertex_buffer_offset_bytes,
                command.index_buffer_offset_bytes,
            );
            let floats = (command.used_vertex_count.min(8) * 8) as usize;
            let mut line = String::from("   ");
            for i in 0..floats {
                let v = at.add(i).read_unaligned();
                if v.is_finite() && v.abs() < 1.0e4 {
                    let _ = write!(line, " {v:.4}");
                } else {
                    let _ = write!(line, " #{:08x}", v.to_bits());
                }
            }
            let _ = writeln!(out, "{line}");
            let c = &command.shader_constants;
            let _ = writeln!(
                out,
                "    c0 {:.3} {:.3} {:.3} {:.3} c3 {:.4} {:.4} {:.4} {:.4} wh {:.6} {:.6}",
                c[0], c[1], c[2], c[3], c[12], c[13], c[14], c[15], c[0xe], c[0xf]
            );
            let mut sub = command.subcommands_pre.first;
            while !sub.is_null() {
                let id = (*sub).id;
                if id == 1 {
                    let rect = (sub.add(1) as *const [f32; 4]).read_unaligned();
                    let _ = writeln!(out, "    scissor {rect:?}");
                } else {
                    let _ = writeln!(out, "    sub {id}");
                }
                sub = (*sub).next;
            }
        }
        let path = dir.join(format!("hud-dump-{}.txt", probe.dumps));
        if let Err(e) = std::fs::write(&path, out) {
            warn!("Couldn't write {}: {e}", path.display());
        }
    }
}
