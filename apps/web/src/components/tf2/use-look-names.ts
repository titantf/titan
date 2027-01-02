"use client";

// The names of the skins and unusual effects on some picked items, from the
// published TF2 item data. A file is only asked for when an item needs it.

import type { LoadoutSlot } from "@hype/contracts/tf2-creations/loadout-item";
import { effectsOfKind, skinsOf } from "@hype/contracts/tf2-items/look";
import { useCallback } from "react";

import { festivePicture } from "./festive-picture";
import { useSkinsFile, useUnusualsFile } from "./item-look/use-item-look";
import { type KitItem, type SlotId, slotKind } from "./loadout-kit";
import type { LookNames } from "./worn-look";

export interface ItemNames extends LookNames {
	/** The picture of its skin, where there is one; with its festive lights. */
	picture?: string;
}

/** Reads the names of an item in a slot, as a kit or a saved loadout names
 * that slot. */
export function useLookNames(
	items: readonly (KitItem | undefined)[]
): (slot: LoadoutSlot | SlotId, item: KitItem) => ItemNames {
	const { data: skins } = useSkinsFile(
		items.some((item) => item?.skin !== undefined)
	);
	const { data: unusuals } = useUnusualsFile(
		items.some((item) => item?.unusual !== undefined)
	);
	return useCallback(
		(slot, { defindex, festive, skin: skinId, unusual }) => {
			const kind = slotKind(slot);
			const skin =
				skins && skinId !== undefined
					? skinsOf(skins, { defindex, kind }).find(({ id }) => id === skinId)
					: undefined;
			const effect =
				unusuals && unusual !== undefined
					? effectsOfKind(unusuals, kind).find(({ id }) => id === unusual)
					: undefined;
			const picture = skin?.picture ?? undefined;
			return {
				effect: effect?.name,
				picture: festive && picture ? festivePicture(picture) : picture,
				skin: skin?.name,
			};
		},
		[skins, unusuals]
	);
}
