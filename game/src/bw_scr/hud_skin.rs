//! A race's own art for the split console: three pictures (the minimap's, the status panel's and the
//! command card's) drawn in place of the console's art, each with windows that the console's
//! controls are fitted into.
//!
//! The pictures are kept at twice the size they were painted at, and are drawn from textures made
//! at exactly the size they're shown at, so they stay sharp from 1080p to 4K at any console size.

use std::sync::OnceLock;

use image::RgbaImage;
use image::imageops::FilterType;

use super::split_hud::Race;

pub const PICTURES: usize = 3;

/// A window of a picture, `[left, top, right, bottom]` in the picture's own pixels.
pub type Window = [f32; 4];

pub struct Picture {
    /// The picture's size in its own pixels.
    pub size: [u32; 2],
    webp: &'static [u8],
}

/// The windows the console's controls are fitted into. The minimap's are in the first picture, the
/// APM count's, status panel's, menu button's and portrait's in the second, the command buttons'
/// in the third.
pub struct Windows {
    pub minimap: Window,
    /// The minimap's two buttons, left to right.
    pub minimap_buttons: [Window; 2],
    pub apm: Window,
    pub status: Window,
    pub menu: Window,
    pub portrait: Window,
    /// The command buttons' wells, left to right and then down.
    pub wells: [Window; 9],
}

pub struct Skin {
    pub pictures: [Picture; PICTURES],
    pub windows: Windows,
}

macro_rules! picture {
    ($name:literal, $w:literal, $h:literal) => {
        Picture {
            size: [$w, $h],
            webp: include_bytes!(concat!("../../files/hud/", $name, ".webp")),
        }
    };
}

include!("hud_skin_table.rs");

pub fn skin(race: Race) -> &'static Skin {
    match race {
        Race::Zerg => &ZERG,
        Race::Terran => &TERRAN,
        Race::Protoss => &PROTOSS,
    }
}

fn race_index(race: Race) -> usize {
    match race {
        Race::Zerg => 0,
        Race::Terran => 1,
        Race::Protoss => 2,
    }
}

static DECODED: [[OnceLock<Option<RgbaImage>>; PICTURES]; 3] =
    [const { [const { OnceLock::new() }; PICTURES] }; 3];

/// A picture, decoded on first use.
fn image(race: Race, picture: usize) -> Option<&'static RgbaImage> {
    DECODED[race_index(race)][picture]
        .get_or_init(|| {
            let bytes = skin(race).pictures[picture].webp;
            match image::load_from_memory_with_format(bytes, image::ImageFormat::WebP) {
                Ok(image) => Some(image.to_rgba8()),
                Err(e) => {
                    error!("Couldn't decode the {race:?} HUD art's picture {picture}: {e}");
                    None
                }
            }
        })
        .as_ref()
}

/// Whether the picture is solid at `[u, v]`, shares of it across and down from its top left: where
/// a click lands on the art rather than past its edge.
pub fn opaque(race: Race, picture: usize, [u, v]: [f32; 2]) -> bool {
    let Some(image) = image(race, picture) else {
        return true;
    };
    if !(0.0..1.0).contains(&u) || !(0.0..1.0).contains(&v) {
        return false;
    }
    let x = (u * image.width() as f32) as u32;
    let y = (v * image.height() as f32) as u32;
    image.get_pixel(x, y).0[3] >= 96
}

/// The picture at `size`, as straight-alpha RGBA rows. Resized with its colors weighted by their
/// alpha, so its edges don't pick up the black of the transparent pixels around them.
pub fn resampled(race: Race, picture: usize, size: [u32; 2]) -> Option<Vec<u8>> {
    let image = image(race, picture)?;
    if size[0] == 0 || size[1] == 0 {
        return None;
    }
    let mut premultiplied = image.clone();
    for pixel in premultiplied.pixels_mut() {
        let a = u16::from(pixel.0[3]);
        for c in &mut pixel.0[..3] {
            *c = ((u16::from(*c) * a + 127) / 255) as u8;
        }
    }
    let mut resized =
        image::imageops::resize(&premultiplied, size[0], size[1], FilterType::Lanczos3);
    for pixel in resized.pixels_mut() {
        let a = u32::from(pixel.0[3]);
        for c in &mut pixel.0[..3] {
            *c = (u32::from(*c) * 255 + a / 2)
                .checked_div(a)
                .map_or(0, |v| v.min(255) as u8);
        }
    }
    Some(resized.into_raw())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_picture_decodes_at_its_listed_size() {
        for race in [Race::Zerg, Race::Terran, Race::Protoss] {
            for (i, picture) in skin(race).pictures.iter().enumerate() {
                let image = image(race, i).expect("decodes");
                assert_eq!(
                    [image.width(), image.height()],
                    picture.size,
                    "{race:?} {i}"
                );
            }
        }
    }

    #[test]
    fn windows_lie_inside_their_pictures() {
        for race in [Race::Zerg, Race::Terran, Race::Protoss] {
            let skin = skin(race);
            let w = &skin.windows;
            let inside = |picture: usize, r: Window| {
                let [pw, ph] = skin.pictures[picture].size.map(|v| v as f32);
                r[0] >= 0.0 && r[1] >= 0.0 && r[2] <= pw && r[3] <= ph && r[0] < r[2] && r[1] < r[3]
            };
            assert!(inside(0, w.minimap));
            assert!(w.minimap_buttons.iter().all(|&r| inside(0, r)));
            for r in [w.apm, w.status, w.menu, w.portrait] {
                assert!(inside(1, r), "{race:?} {r:?}");
            }
            assert!(w.wells.iter().all(|&r| inside(2, r)));
        }
    }

    #[test]
    fn a_resized_picture_keeps_its_edges_clean() {
        let rgba = resampled(Race::Protoss, 1, [300, 120]).unwrap();
        assert_eq!(rgba.len(), 300 * 120 * 4);
        // Somewhere along the top is clear, past the frame's curve.
        assert!(rgba.chunks(4).take(300).any(|p| p[3] == 0));
    }
}
