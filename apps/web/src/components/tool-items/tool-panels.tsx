"use client";

// The tool items in the inspect view: a Paint Can (#1357), a Title Resizer
// (#1676), a Naming or Description Tag, a Strange tool (#1358) or a weapon kit
// (#1658, #1844) with its Use button, and what they did to the copy shown. A
// pet, a pet egg and pet food (#1608) have their card here too.
import type { InspectResult, InventoryRow } from "@hype/contracts/inventory";
import { itemTagKind } from "@hype/contracts/item-tags";
import { strangeToolKind } from "@hype/contracts/strange-tools";
import { isTitleResizer } from "@hype/contracts/title-size";
import { weaponKitKind } from "@hype/contracts/weapon-kits";
import dynamic from "next/dynamic";

import { ItemTagPanel } from "@/components/item-tags/item-tag-panel";
import { isPaintCanType } from "@/components/paint/paint-look";
import { PaintPanel } from "@/components/paint/paint-panel";
import { StrangePanel } from "@/components/strange/strange-panel";
import { TitleSizePanel } from "@/components/title-size/title-size-panel";
import { WeaponKitPanel } from "@/components/weapon-repair/weapon-kit-panel";

const PetPanel = dynamic(
	() => import("@/components/pets/pet-panel").then((m) => m.PetPanel),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

/** Is this item used from its own card, not with the window's main button? */
export const isToolItem = (item: InventoryRow): boolean =>
	isPaintCanType(item.type) ||
	isTitleResizer(item) ||
	itemTagKind(item.type) !== null ||
	strangeToolKind(item.type) !== null ||
	weaponKitKind(item.type) !== null;

/** The cards of the tools; a wrapped present has none. */
export function ToolPanels({
	actions,
	item,
	onDone,
}: {
	/** What its owner can do with the copy; null for everyone else. */
	actions: InspectResult["actions"];
	item: InventoryRow;
	onDone: () => void;
}) {
	const props = { item, onDone, owned: Boolean(actions) };
	return item.wrap ? null : (
		<>
			<ItemTagPanel {...props} />
			<StrangePanel {...props} />
			<PaintPanel {...props} />
			<TitleSizePanel {...props} />
			<WeaponKitPanel {...props} />
			<PetPanel {...props} stays={Boolean(actions?.refusals?.trade)} />
		</>
	);
}
