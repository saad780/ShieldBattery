//! Only conventional selections and orders go onto the wire or into a replay.
//! The selection displayed by the engine must be restored after each command.
pub(super) const ZOOM: u32 = 1;
pub(super) const BUILDINGS: u32 = 2;
pub(super) const GROUPS: u32 = 4;
pub(super) const ARMY: u32 = 8;
pub(super) const IDLE: u32 = 16;
pub(super) const CYCLE: u32 = 32;
pub(super) const TRAIN: u32 = 64;
pub(super) const LIMIT: u32 = 63 << 9;
pub(super) const AUTO_MINE: u32 = 1 << 15;
pub(super) const VERSION: u32 = 1 << 16;

pub(super) fn controls(value: u32) -> u32 {
    if !(VERSION..=VERSION + AUTO_MINE + (36 << 9) + 511).contains(&value)
        || limit(value) > 48
        || (value & TRAIN != 0 && value & BUILDINGS == 0)
    {
        return 0;
    }
    value & (AUTO_MINE | LIMIT | 127)
}

pub(super) fn limit(value: u32) -> usize {
    12 + ((value & LIMIT) >> 9) as usize
}

/// Width relative to the regular view. A Windows wheel detent is 120 units, but high-resolution
/// wheels can deliver fractions of a detent.
pub(super) struct CameraZoom {
    pub width: f32,
    normal: Option<f32>,
}

impl Default for CameraZoom {
    fn default() -> Self {
        Self {
            width: 1.5,
            normal: None,
        }
    }
}

impl CameraZoom {
    pub fn scroll(&mut self, delta: i16) {
        self.width = (self.width - f32::from(delta) / 1200.0).clamp(1.0, 1.5);
    }

    /// Always derive zoom from the original scale. SC:R may reset it after initialization or
    /// after changing display modes. The current view already includes the current zoom.
    pub fn target(
        &mut self,
        enabled: bool,
        current: f32,
        view: (u32, u32),
        map: (u32, u32),
    ) -> Option<f32> {
        if !current.is_finite() || current <= 0.0 || [view.0, view.1, map.0, map.1].contains(&0) {
            return None;
        }
        let target = if enabled {
            let normal = *self.normal.get_or_insert(current);
            let min_zoom =
                current * (view.0 as f32 / map.0 as f32).max(view.1 as f32 / map.1 as f32);
            (normal / self.width).max(min_zoom).min(normal)
        } else {
            self.normal.take()?
        };
        ((target - current).abs() > 0.0001).then_some(target)
    }
}

pub(super) fn select(tags: &[u32]) -> Vec<u8> {
    assert!((1..=12).contains(&tags.len()));
    let mut packet = vec![0x63, tags.len() as u8];
    for tag in tags {
        packet.extend_from_slice(&tag.to_le_bytes());
    }
    packet
}

pub(super) fn batches(tags: &[u32], building: bool, command: &[u8]) -> Vec<Vec<u8>> {
    let width = if building { 1 } else { 12 };
    let mut packets = vec![command.to_vec()];
    for group in tags.chunks(width).skip(1) {
        packets.push(select(group));
        packets.push(command.to_vec());
    }
    if tags.len() > width {
        packets.push(select(&tags[..width]));
    }
    packets
}

// Prefer the shortest queue. Rotate ties so successive presses in a single turn spread out.
pub(super) fn shortest(queues: &[(u32, usize)], cursor: &mut usize) -> Option<u32> {
    if queues.is_empty() {
        return None;
    }
    let n = queues.len();
    let index = (0..n)
        .map(|i| (i + *cursor) % n)
        .filter(|&i| queues[i].1 < 5)
        .min_by_key(|&i| queues[i].1)?;
    *cursor = (index + 1) % n;
    Some(queues[index].0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zoom_uses_the_original_scale_and_recovers_from_display_resets() {
        let mut zoom = CameraZoom::default();
        let map = (4096, 3072);
        let view = (800, 480);
        assert_eq!(zoom.target(true, 1.0, view, (0, 0)), None);
        assert_eq!(zoom.target(false, 1.0, view, map), None);
        let wide = zoom.target(true, 1.0, view, map).unwrap();
        assert_eq!(wide, 1.0 / 1.5);
        assert_eq!(zoom.target(true, wide, (1200, 720), map), None);
        assert_eq!(zoom.target(true, 1.0, view, map), Some(wide));
        assert_eq!(zoom.target(false, wide, (1200, 720), map), Some(1.0));
        assert_eq!(zoom.target(false, 1.0, view, map), None);
    }

    #[test]
    fn wheel_zoom_respects_both_map_edges_and_the_lobby_limit() {
        let mut zoom = CameraZoom::default();
        let view = (800, 480);
        assert_eq!(zoom.target(true, 1.0, view, (1000, 720)), Some(0.8));
        assert_eq!(zoom.target(true, 1.0, view, (2000, 600)), Some(0.8));
        zoom.scroll(60);
        zoom.scroll(60);
        assert!((zoom.width - 1.4).abs() < 0.001);
        zoom.scroll(1200);
        assert_eq!(zoom.width, 1.0);
        zoom.scroll(-1200);
        assert_eq!(zoom.width, 1.5);
    }

    #[test]
    fn version_and_limit() {
        assert_eq!(limit(controls(84479)), 48);
        assert_eq!(controls(84479) & (ARMY | IDLE | CYCLE | ZOOM | GROUPS), 61);
        assert_eq!(limit(controls(0)), 12);
        assert_eq!(controls(84480), 0);
        assert_eq!(controls(84479) & AUTO_MINE, 0);
        assert_eq!(controls(VERSION | AUTO_MINE), AUTO_MINE);
        assert_eq!(controls(84479 | AUTO_MINE), controls(84479) | AUTO_MINE);
        assert_eq!(limit(controls(84479 | AUTO_MINE)), 48);
        assert_eq!(controls(84480 | AUTO_MINE), 0);
        assert_eq!(controls(VERSION | TRAIN), 0);
        assert_eq!(controls(VERSION | 256 | 128), 0);
    }

    #[test]
    fn commands_restore_primary_selection() {
        let tags: Vec<_> = (1..=48).collect();
        for n in 1..=48 {
            for buildings in [false, true] {
                let width = if buildings { 1 } else { 12 };
                let primary = &tags[..width.min(n)];
                let mut group = primary.to_vec();
                let mut ordered: Vec<u32> = Vec::new();
                for p in batches(&tags[..n], buildings, &[0x60, 17]) {
                    if p[0] == 0x63 {
                        assert!(usize::from(p[1]) <= width);
                        group = p[2..]
                            .as_chunks::<4>()
                            .0
                            .iter()
                            .map(|v| u32::from_le_bytes(*v))
                            .collect();
                        assert_eq!(group.len(), p[1] as usize);
                    } else {
                        assert_eq!(p, [0x60, 17]);
                        ordered.extend(&group);
                    }
                }
                assert_eq!(group, primary);
                assert_eq!(ordered, &tags[..n]);
            }
        }
    }

    #[test]
    fn train_once_per_press() {
        let mut cursor = 0;
        let queues = [(42, 5), (8, 1), (9, 1), (5, 3)];
        assert_eq!(shortest(&queues, &mut cursor), Some(8));
        assert_eq!(shortest(&queues, &mut cursor), Some(9));
        assert_eq!(shortest(&[(42, 5)], &mut cursor), None);
    }
}
