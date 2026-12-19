use super::{ACTIVE, BUILDINGS, Selection, available, limit, resolve, selection_kind};
use crate::bw::{self, Bw};
use bw_dat::{Unit, UnitArray, unit};

/// Apply the selection during button activation so the game can refresh the larva command card.
pub(in crate::bw_scr) fn select_larva() -> bool {
    let game = bw::get_bw();
    let (selection, array) = {
        let active = ACTIVE.lock();
        let Some(group) = active.as_ref() else {
            return false;
        };
        unsafe {
            let Some(array) = game.unit_array() else {
                return false;
            };
            let Some(primary) = game.client_selection()[0] else {
                return false;
            };
            if game.local_unique_player_id.resolve() != u32::from(group.player) {
                return false;
            }
            let Some(larvae) = group.larvae(array, primary, game.active_units()) else {
                return false;
            };
            (larvae, array)
        }
    };
    selection.install(array);
    true
}

impl Selection {
    fn larvae(
        &self,
        array: UnitArray,
        primary: Unit,
        active: impl Iterator<Item = Unit>,
    ) -> Option<Self> {
        if !self.buildings
            || self.enabled & BUILDINGS == 0
            || selection_kind(primary.id()) != unit::HATCHERY
            || resolve(array, *self.tags.first()?, self.player) != Some(primary)
        {
            return None;
        }
        let bases: Vec<_> = self
            .tags
            .iter()
            .filter_map(|&tag| resolve(array, tag, self.player))
            .filter(|u| selection_kind(u.id()) == unit::HATCHERY)
            .collect();
        if bases.len() < 2 {
            return None;
        }
        // A larva stays linked to its own base even when bases are adjacent or off screen.
        // Keep the selected bases' order when the lobby limit cuts the list short.
        let mut larvae: Vec<_> = active
            .filter(|&u| u.id() == unit::LARVA && available(u, self.player))
            .filter_map(|u| {
                let parent = u.related()?;
                let index = bases.iter().position(|&base| base == parent)?;
                Some((index, array.to_unique_id(u)))
            })
            .collect();
        if larvae.is_empty() {
            return None;
        }
        larvae.sort_by_key(|&(index, _)| index);
        Some(Self {
            tags: larvae
                .into_iter()
                .take(limit(self.enabled))
                .map(|(_, tag)| tag)
                .collect(),
            player: self.player,
            enabled: self.enabled,
            ..Self::default()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collects_in_base_order_up_to_the_players_limit() {
        let mut sprite: bw::Sprite = unsafe { std::mem::zeroed() };
        let mut slots: [bw::Unit; 20] = unsafe { std::mem::zeroed() };
        for (i, slot) in slots.iter_mut().enumerate() {
            slot.flingy.sprite = &raw mut sprite;
            slot.unit_id = if i < 5 { unit::HATCHERY } else { unit::LARVA }.0;
        }
        for i in 5..20 {
            slots[i].related = &raw mut slots[i % 5];
        }
        let array = unsafe { UnitArray::new(slots.as_mut_ptr(), slots.len()) };
        let primary = array.get_by_unique_id(5).unwrap();
        let expected = [10, 15, 20, 9, 14, 19, 8, 13, 18, 7, 12, 17, 6, 11, 16];
        for cap in [12, 13, 48] {
            let group = Selection {
                tags: vec![5, 4, 3, 2, 1],
                buildings: true,
                enabled: BUILDINGS | ((cap - 12) << 9),
                ..Selection::default()
            };
            let active = (1..=20).filter_map(|tag| array.get_by_unique_id(tag));
            let selected = group.larvae(array, primary, active).unwrap();
            assert_eq!(selected.tags, expected[..cap.min(15) as usize]);
        }
    }

    #[test]
    fn selects_only_live_larvae_of_selected_bases_even_with_an_empty_primary() {
        let mut sprite: bw::Sprite = unsafe { std::mem::zeroed() };
        let mut hidden: bw::Sprite = unsafe { std::mem::zeroed() };
        hidden.flags = 0x20;
        let mut slots: [bw::Unit; 16] = unsafe { std::mem::zeroed() };
        for u in &mut slots {
            u.flingy.sprite = &raw mut sprite;
            u.order = bw_dat::order::PLAYER_GUARD.0;
            u.unit_id = unit::LARVA.0;
        }
        slots[0].unit_id = unit::HATCHERY.0;
        slots[1].unit_id = unit::LAIR.0;
        slots[2].unit_id = unit::HIVE.0;
        slots[3].unit_id = unit::HATCHERY.0;
        slots[4].unit_id = unit::SPAWNING_POOL.0;
        slots[5].unit_id = unit::HIVE.0;
        slots[5].minor_unique_index = 1;
        // Tags 7 and 9 belong to the Hive, tag 8 to the Lair.
        for (i, parent) in [2, 1, 2, 3, 4, 5, 1, 2, 2, 1].into_iter().enumerate() {
            slots[6 + i].related = &raw mut slots[parent];
        }
        slots[12].unit_id = unit::EGG.0;
        slots[13].player = 1;
        slots[14].flingy.sprite = &raw mut hidden;
        slots[15].order = bw_dat::order::DIE.0;
        slots[15].order_state = 1;
        let array = unsafe { UnitArray::new(slots.as_mut_ptr(), slots.len()) };
        let primary = array.get_by_unique_id(1).unwrap();
        let active = || (7..=16).filter_map(|tag| array.get_by_unique_id(tag));
        let mut group = Selection {
            tags: vec![1, 2, 3, 5, 6],
            buildings: true,
            enabled: BUILDINGS,
            ..Selection::default()
        };
        let selected = group.larvae(array, primary, active()).unwrap();
        assert_eq!(selected.tags, [8, 7, 9]);
        assert!(!selected.buildings);
        assert!(group.larvae(array, primary, std::iter::empty()).is_none());
        let other = array.get_by_unique_id(4).unwrap();
        assert!(group.larvae(array, other, active()).is_none());
        group.enabled = 0;
        assert!(group.larvae(array, primary, active()).is_none());
        group.enabled = BUILDINGS;
        group.tags = vec![2];
        let lair = array.get_by_unique_id(2).unwrap();
        assert!(group.larvae(array, lair, active()).is_none());
    }
}
