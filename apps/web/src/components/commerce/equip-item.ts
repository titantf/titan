import type { EquipItem } from "@/components/inventory/equip-button";
import type { ShopItem } from "./types";

/** A shop item as the Equip button and its dialog take it (#1498). */
export const toEquipItem = (item: ShopItem): EquipItem => ({
	function: item.effect ?? null,
	image: item.image,
	itemId: item.id,
	legacyId: item.legacyId,
	name: item.name,
	quality: item.quality,
	type: item.type,
});
