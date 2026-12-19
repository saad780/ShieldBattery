//! Local worker totals below supply and an idle-worker shortcut above the minimap.
use crate::observer::ProductionIcon;
use crate::{tr, tr_plural};
use egui::{Align2, Color32, FontId, Rect, Response, Sense, StrokeKind, Ui, Vec2, vec2};

/// Only the idle button captures the pointer. The supply readout stays transparent to orders.
pub fn render_worker_hud(
    ui: &Ui,
    icon: Option<ProductionIcon>,
    total: u32,
    idle: usize,
) -> Option<Response> {
    let screen = ui.ctx().viewport_rect();
    // Follow the vertical scale of the native 480-high console at every aspect ratio.
    let scale = screen.height() / 1080.0;
    let painter = ui.painter();
    let draw_icon = |cell: Rect| {
        if let Some(icon) = icon
            && let Some(texture) = icon.texture
        {
            icon.paint(painter, texture, cell, Color32::WHITE);
        }
    };
    let label = tr!("observer.columnWorkers", "Workers");
    let number = total.to_string();
    let font = FontId::proportional(17.0 * scale);
    let name = painter.layout_no_wrap(label, font.clone(), Color32::from_rgb(207, 228, 247));
    let value = painter.layout_no_wrap(number, font.clone(), Color32::from_rgb(116, 246, 206));
    let art = if icon.is_some_and(|i| i.texture.is_some()) {
        28.0 * scale
    } else {
        0.0
    };
    let size = vec2(
        art + name.size().x + value.size().x + 25.0 * scale,
        32.0 * scale,
    );
    let row = Rect::from_min_size(
        screen.right_top() + vec2(-size.x - 12.0 * scale, 38.0 * scale),
        size,
    );
    painter.rect_filled(row, 4.0, Color32::from_black_alpha(178));
    draw_icon(Rect::from_center_size(
        row.left_center() + vec2(18.0 * scale, 0.),
        Vec2::splat(24.0 * scale),
    ));
    painter.galley(
        row.left_center() + vec2(art + 7.0 * scale, -name.size().y / 2.),
        name,
        Color32::WHITE,
    );
    painter.galley(
        row.right_center() - vec2(value.size().x + 8.0 * scale, value.size().y / 2.),
        value,
        Color32::WHITE,
    );

    if idle == 0 {
        return None;
    }
    let text = tr_plural!(
        "observer.idleWorkers",
        idle,
        one = "{{count}} idle",
        other = "{{count}} idle"
    );
    let gold = Color32::from_rgb(255, 203, 94);
    let count = painter.layout_no_wrap(text, FontId::proportional(19.0 * scale), gold);
    let size = vec2(art + count.size().x + 70.0 * scale, 42.0 * scale);
    let button = Rect::from_min_size(screen.left_top() + vec2(14.0, 612.0) * scale, size);
    let response = ui.interact(button, ui.id().with("rally-idle"), Sense::click());
    let fill = if response.is_pointer_button_down_on() {
        Color32::from_rgb(105, 68, 23)
    } else if response.hovered() {
        Color32::from_rgb(65, 55, 36)
    } else {
        Color32::from_rgb(16, 27, 44)
    };
    painter.rect(button, 5.0, fill, (1.5 * scale, gold), StrokeKind::Inside);
    draw_icon(Rect::from_center_size(
        button.left_center() + vec2(21.0 * scale, 0.),
        Vec2::splat(28.0 * scale),
    ));
    painter.galley(
        button.left_center() + vec2(art + 11.0 * scale, -count.size().y / 2.),
        count,
        gold,
    );
    let key = Rect::from_center_size(
        button.right_center() - vec2(25.0 * scale, 0.),
        vec2(32., 24.) * scale,
    );
    painter.rect_filled(key, 3.0, Color32::from_white_alpha(26));
    painter.text(
        key.center(),
        Align2::CENTER_CENTER,
        "F3",
        font,
        Color32::WHITE,
    );
    Some(response)
}

#[cfg(test)]
mod tests {
    use super::*;
    use egui::{Context, Event, Modifiers, PointerButton, Pos2, RawInput};

    #[test]
    fn button_only_takes_input_while_workers_are_idle() {
        let ctx = Context::default();
        let frame = |idle, events| {
            let mut result = None;
            let input = RawInput {
                screen_rect: Some(Rect::from_min_size(Pos2::ZERO, vec2(1920., 1080.))),
                events,
                ..Default::default()
            };
            ctx.run_ui(input, |ui| {
                result = render_worker_hud(ui, None, 14, idle);
            })
            .textures_delta
            .clear();
            result
        };
        assert!(frame(0, vec![]).is_none());
        let button = frame(4, vec![]).unwrap().rect;
        let pos = button.center();
        let press = |pressed| Event::PointerButton {
            pos,
            pressed,
            button: PointerButton::Primary,
            modifiers: Modifiers::NONE,
        };
        assert!(
            !frame(4, vec![Event::PointerMoved(pos), press(true)])
                .unwrap()
                .clicked()
        );
        assert!(frame(4, vec![press(false)]).unwrap().clicked());
        assert!(frame(0, vec![]).is_none());
    }
}
