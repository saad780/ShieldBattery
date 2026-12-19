//! The playing console's frame. The minimap and orders stay at the game's coordinates.
//! All measurements are in the console's 480-high coordinate system.
use crate::kit::text::{self, BodyWeight};
use crate::observer::{RaceView, SelectedUnitView};
use egui::{Align2, Color32, Mesh, Pos2, Rect, Shape, Stroke, StrokeKind, Ui, pos2, vec2};

#[derive(Clone, Copy)]
pub struct Dock {
    pub screen: Rect,
    pub center: Rect,
    pub scale: u8,
    pub race: RaceView,
    /// A queue, transport, or other game-owned status panel keeps its native buttons.
    pub native: Option<Rect>,
}

impl Dock {
    pub fn new(screen: Rect, race: RaceView, scale: u8, native: Option<Rect>) -> Self {
        let unit = screen.height() / 480.0;
        let scale = scale.clamp(65, 90);
        let height = 96.0 * f32::from(scale) / 100.0;
        let center = Rect::from_min_max(
            screen.left_bottom() + vec2(160., -height) * unit,
            screen.right_bottom() - vec2(250., 0.) * unit,
        );
        Self {
            screen,
            center,
            scale,
            race,
            native,
        }
    }

    pub fn roster(&self) -> Rect {
        let unit = self.screen.height() / 480.0;
        let mut panel = self.center.shrink(5.0 * unit);
        if panel.width() > 320.0 * unit {
            panel.min.x += 58.0 * unit;
        }
        panel
    }

    fn palette(&self) -> (Color32, Color32, Color32) {
        let rgb = Color32::from_rgb;
        match self.race {
            RaceView::Zerg => (rgb(31, 13, 35), rgb(137, 50, 75), rgb(244, 153, 88)),
            RaceView::Protoss => (rgb(7, 24, 47), rgb(192, 137, 46), rgb(80, 237, 246)),
            _ => (rgb(14, 26, 37), rgb(78, 110, 133), rgb(255, 191, 74)),
        }
    }

    /// The shapes go under native controls, so even the unlit parts of a button remain usable.
    pub fn frame(&self) -> Vec<Shape> {
        let mut shapes = Vec::with_capacity(270);
        let s = self.screen.height() / 480.0;
        let (base, rim, glow) = self.palette();
        let rect = self.screen;
        let band = rect.with_min_y(self.center.top());
        let mut plates = vec![
            band,
            Rect::from_min_max(
                rect.left_bottom() + vec2(0., -160.) * s,
                rect.left_bottom() + vec2(158., 0.) * s,
            ),
            Rect::from_min_max(
                rect.right_bottom() - vec2(248., 102.) * s,
                rect.right_bottom(),
            ),
            Rect::from_min_max(
                rect.right_bottom() - vec2(144., 154.) * s,
                rect.right_bottom(),
            ),
        ];
        if let Some(stats) = self.native {
            plates.push(stats.expand(4.0 * s).intersect(rect));
        }
        for plate in plates {
            let w = plate.width() / s;
            let r = match self.race {
                RaceView::Zerg => 11.0,
                RaceView::Protoss => 6.0,
                _ => 2.0,
            };
            let point = |x: f32, y: f32| plate.left_top() + vec2(x, y) * s;
            let round = (s * r).round() as u8;
            shapes.push(Shape::rect_filled(plate, round, base));
            shapes.push(Shape::rect_stroke(
                plate,
                round,
                Stroke::new(1.3 * s, rim),
                StrokeKind::Inside,
            ));
            shapes.push(Shape::rect_stroke(
                plate.shrink(1.75 * s),
                round,
                Stroke::new(0.55 * s, rim.gamma_multiply(0.45)),
                StrokeKind::Inside,
            ));
            let (pitch, shine) = match self.race {
                RaceView::Zerg => (36., Color32::from_rgb(223, 109, 84)),
                RaceView::Protoss => (66., Color32::from_rgb(255, 231, 158)),
                _ => (46., Color32::from_rgb(159, 191, 210)),
            };
            // Leave the center of each plate open for the native widget. The upper rail
            // extends onto the playfield by only a few points, including its raised details.
            let rail_index = shapes.len();
            let mut rail = Mesh::default();
            let inset = r.max(3.);
            let n = ((w - 2. * inset) / pitch).round().max(1.) as usize;
            let step = (w - 2. * inset) / n as f32;
            let shadow = Color32::from_black_alpha(200);
            for i in 0..n {
                let left = inset + step * i as f32;
                let x = left + step * 0.5;
                let right = left + step;
                match self.race {
                    RaceView::Zerg => {
                        // Overlapping shell segments with a hard lip and a warm joint.
                        let mut prev = [Pos2::ZERO; 3];
                        let crest = if i % 3 == 0 { 5.3 } else { 3.5 };
                        for j in 0..=12 {
                            let t = j as f32 / 12.;
                            let arc = (std::f32::consts::PI * t).sin();
                            let u = left + step * t;
                            let next = [
                                point(u, 1. - crest * arc),
                                point(u + arc * 2., 2. - crest * arc * 0.64),
                                point(u, 4. + 0.7 * arc),
                            ];
                            if j > 0 {
                                bevel(&mut rail, prev[0], next[0], next[1], prev[1], [rim, shine]);
                                bevel(&mut rail, prev[1], next[1], next[2], prev[2], [rim, base]);
                            }
                            prev = next;
                        }
                        shapes.push(Shape::circle_filled(point(left, 1.5), 3.1 * s, shadow));
                        shapes.push(Shape::circle_filled(point(left, 1.5), 1.6 * s, glow));
                    }
                    RaceView::Protoss => {
                        // Swept gold shoulders flank a luminous, faceted crystal.
                        for sign in [-1., 1.] {
                            let at = |offset, y| point(x + offset * sign, y);
                            let span = step / 2.;
                            bevel(
                                &mut rail,
                                at(span, 0.),
                                at(8., -4.),
                                at(4., 1.),
                                at(span, 1.),
                                [shine, rim],
                            );
                            bevel(
                                &mut rail,
                                at(span, 1.),
                                at(4., 1.),
                                at(8., 4.),
                                at(span, 2.),
                                [rim, base],
                            );
                        }
                        let diamond = |width: f32, height: f32, color| {
                            Shape::convex_polygon(
                                vec![
                                    point(x - width, 0.),
                                    point(x, -height),
                                    point(x + width, 0.),
                                    point(x, height),
                                ],
                                color,
                                Stroke::NONE,
                            )
                        };
                        shapes.push(diamond(7., 5.6, rim));
                        shapes.push(diamond(5.5, 4.5, base));
                        shapes.push(diamond(3.8, 3.1, glow));
                        shapes.push(Shape::line_segment(
                            [point(x - 2., 0.), point(x, -1.7)],
                            Stroke::new(s, Color32::WHITE),
                        ));
                    }
                    _ => {
                        // Chamfered metal plates, recessed vents and hazard flashes.
                        bevel(
                            &mut rail,
                            point(left + 3., -3.),
                            point(right - 3., -3.),
                            point(right, 0.),
                            point(left, 0.),
                            [shine, rim],
                        );
                        bevel(
                            &mut rail,
                            point(left, 0.),
                            point(right, 0.),
                            point(right - 2., 4.),
                            point(left + 2., 4.),
                            [rim, base],
                        );
                        for j in -2..=2 {
                            let u = x + j as f32 * 4.;
                            let color = if i % 3 == 0 { glow } else { shadow };
                            shapes.push(Shape::line_segment(
                                [point(u - 1., 2.5), point(u + 1., -1.5)],
                                Stroke::new(2.1 * s, color),
                            ));
                        }
                        for u in [left + 4., right - 4.] {
                            shapes.push(Shape::circle_filled(point(u, 0.), 1.1 * s, shadow));
                        }
                    }
                }
            }
            // Under the gems and bolts but above the plate's base and inset border.
            shapes.insert(rail_index, Shape::mesh(rail));
        }
        shapes
    }

    pub fn readout(&self, ui: &Ui, seconds: u64, apm: Option<u32>) {
        let s = self.screen.height() / 480.0;
        if self.roster().left() - self.center.left() < 55. * s
            || self
                .native
                .is_some_and(|r| r.left() < self.roster().left() + 4. * s)
        {
            return;
        }
        let (_, rim, glow) = self.palette();
        let at = self.center.left_center() + vec2(31.0 * s, 0.);
        let p = ui.painter();
        p.text(
            at - vec2(0., 6. * s),
            Align2::CENTER_CENTER,
            format!("{}:{:02}", seconds / 60, seconds % 60),
            text::numeral_strong(11. * s).font,
            glow,
        );
        if let Some(apm) = apm {
            p.text(
                at + vec2(0., 7. * s),
                Align2::CENTER_CENTER,
                format!("{apm} APM"),
                text::body(7. * s, BodyWeight::Medium).font,
                Color32::from_gray(215),
            );
        }
        let edge = at + vec2(28. * s, 0.);
        p.line_segment(
            [edge - vec2(0., 16. * s), edge + vec2(0., 16. * s)],
            Stroke::new(s, rim),
        );
    }

    /// A single mobile unit uses the same live wireframe as a group, with the vital pools
    /// drawn alongside. Clicking the card brings back the game's full upgrade readout.
    pub fn unit(&self, ui: &Ui, unit: &SelectedUnitView) -> bool {
        let rect = self.roster();
        let s = self.screen.height() / 480.;
        let (_, rim, glow) = self.palette();
        let response = ui.interact(rect, ui.id().with("compact-status"), egui::Sense::click());
        let p = ui.painter();
        if response.hovered() {
            p.rect_filled(rect, 4., rim.gamma_multiply(0.23));
        }
        let icon =
            Rect::from_center_size(rect.left_center() + vec2(24. * s, 0.), vec2(42., 42.) * s);
        if let Some(texture) = unit.icon.texture {
            unit.icon.paint(p, texture, icon, Color32::WHITE);
        }
        let x = rect.left() + 51. * s;
        let pools = [
            (unit.hit_points, Color32::from_rgb(96, 225, 151)),
            (unit.shields, Color32::from_rgb(100, 182, 255)),
            (unit.energy, Color32::from_rgb(216, 143, 255)),
        ];
        let end = rect.right() - 6. * s;
        let label = text::body(9.0 * s, BodyWeight::Medium).with_color(glow);
        let name = label.layout(
            ui.ctx(),
            label.job_truncated(unit.name.as_deref().unwrap_or(""), end - x),
        );
        p.galley(pos2(x, rect.center().y - 25. * s), name, glow);
        for (i, ((value, max), color)) in pools
            .into_iter()
            .filter_map(|(pool, color)| pool.map(|v| (v, color)))
            .enumerate()
        {
            let y = rect.center().y + (-6. + i as f32 * 10.0) * s;
            let track = Rect::from_min_max(pos2(x, y - 1.5 * s), pos2(end - 52. * s, y + 1.5 * s));
            p.rect_filled(track, s, Color32::from_white_alpha(33));
            let width = track.width() * (value as f32 / max.max(1) as f32).min(1.);
            p.rect_filled(track.with_max_x(x + width), s, color);
            p.text(
                pos2(end, y),
                Align2::RIGHT_CENTER,
                format!("{value}/{max}"),
                text::numeral(7. * s).font,
                color,
            );
        }
        response.clicked()
    }
}

/// A shaded face with matching colors along its two long edges.
fn bevel(mesh: &mut Mesh, a: Pos2, b: Pos2, c: Pos2, d: Pos2, colors: [Color32; 2]) {
    let start = mesh.vertices.len() as u32;
    for (point, color) in [
        (a, colors[0]),
        (b, colors[0]),
        (c, colors[1]),
        (d, colors[1]),
    ] {
        mesh.colored_vertex(point, color);
    }
    mesh.add_triangle(start, start + 1, start + 2);
    mesh.add_triangle(start, start + 2, start + 3);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_roster_clears_both_wings_and_the_frame_spans_the_screen() {
        for (w, h) in [
            (1280., 720.),
            (1280., 960.),
            (1920., 1080.),
            (2560., 1440.),
            (3440., 1440.),
            (3840., 2160.),
        ] {
            let screen = Rect::from_min_size(egui::Pos2::ZERO, vec2(w, h));
            for race in [RaceView::Protoss, RaceView::Zerg, RaceView::Terran] {
                for pct in [65, 67, 90] {
                    let dock = Dock::new(screen, race, pct, None);
                    assert!(dock.center.contains_rect(dock.roster()));
                    assert!(
                        !dock
                            .roster()
                            .intersects(crate::observer::minimap_reserve(screen))
                    );
                    assert!(dock.roster().width() > h * 0.42);
                    let frame = dock.frame();
                    assert_eq!(frame[0].visual_bounding_rect().width(), w);
                    assert!(dock.center.height() < h / 5.);
                }
            }
        }
    }
}
