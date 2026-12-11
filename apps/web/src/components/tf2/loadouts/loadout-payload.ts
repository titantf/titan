// A builder loadout as the saves routes store it, and back. The builder
// keeps a loadout as its link (class, six slots, the weapon in hand); the
// account keeps the contract's payload (class, items by slot, the weapon in
// hand). No React here.

import type { Loadout } from "@hype/contracts/tf2-creations/index";
import type { LoadoutItem } from "@hype/contracts/tf2-creations/loadout-item";
import { findLoadoutItemProblems } from "@hype/contracts/tf2-creations/loadout-item";
import type {
	ClassCatalog,
	ItemPick,
	MercSpec,
	UnusualEffectId,
} from "@hype/tf-stage";
import { UNUSUAL_BY_TF_ID } from "@hype/tf-stage";
import type { Kit, SlotId } from "../loadout-kit";
import { isWeaponSlot, mercSpec, SLOT_IDS, starterKit } from "../loadout-kit";
import type { LoadoutLink } from "../loadout-link";
import { MAX_LOADOUT_NAME, writeLoadout } from "../loadout-link";

export type LoadoutPayload = Loadout["Payload"];

const COSMETIC_SLOTS: readonly SlotId[] = SLOT_IDS.filter(
	(slot) => !isWeaponSlot(slot)
);

/** TF2's particle id of each unusual effect the stage draws. */
const TF_ID_BY_EFFECT = new Map<UnusualEffectId, number>(
	Object.entries(UNUSUAL_BY_TF_ID).map(
		([id, effect]): [UnusualEffectId, number] => [effect, Number(id)]
	)
);

function payloadItem(
	slot: SlotId,
	pick: ItemPick,
	unusual: number | undefined
): LoadoutItem {
	return {
		defindex: pick.defindex,
		slot: isWeaponSlot(slot) ? slot : "cosmetic",
		...(pick.paint === undefined ? {} : { paint: pick.paint }),
		...(pick.style === undefined ? {} : { style: pick.style }),
		...(unusual === undefined ? {} : { unusual }),
	};
}

/**
 * What the account keeps of a builder loadout. A class that still wears what
 * it walked in with is saved in exactly that. The merc's one unusual effect
 * rides on its first cosmetic, as it does in TF2.
 */
export function loadoutPayload(
	loadout: LoadoutLink,
	catalog: ClassCatalog
): LoadoutPayload {
	const kit = loadout.kit ?? starterKit(catalog, loadout.cls);
	const effect = loadout.effect
		? TF_ID_BY_EFFECT.get(loadout.effect)
		: undefined;
	const crowned = COSMETIC_SLOTS.find((slot) => kit[slot]);
	const items = SLOT_IDS.flatMap((slot) => {
		const pick = kit[slot];
		return pick
			? [payloadItem(slot, pick, slot === crowned ? effect : undefined)]
			: [];
	});
	return {
		class: loadout.cls,
		held: loadout.held,
		items,
		schemaVersion: 1,
	};
}

/** The first thing the item rules refuse in a payload, in words; null when
 * it can be sent. */
export function payloadProblem(payload: LoadoutPayload): string | null {
	return findLoadoutItemProblems(payload.items)[0]?.message ?? null;
}

/**
 * A saved loadout back in the builder's shape. Cosmetics fill the three
 * cosmetic slots in order, and a slot the builder does not have is left out.
 */
export function payloadLoadout(
	payload: LoadoutPayload,
	name: string
): LoadoutLink {
	const kit: Kit = {};
	const free = [...COSMETIC_SLOTS];
	let effect: UnusualEffectId | "" = "";
	for (const item of payload.items) {
		const slot = isWeaponSlot(item.slot)
			? item.slot
			: item.slot === "cosmetic" && free.shift();
		if (!slot) {
			continue;
		}
		kit[slot] = {
			defindex: item.defindex,
			...(item.paint === undefined ? {} : { paint: item.paint }),
			...(item.style === undefined ? {} : { style: item.style }),
		};
		if (item.unusual !== undefined && !effect) {
			effect = UNUSUAL_BY_TF_ID[item.unusual] ?? "";
		}
	}
	return {
		cls: payload.class,
		effect,
		held: payload.held,
		kit,
		name: name.slice(0, MAX_LOADOUT_NAME),
	};
}

/** Two payloads that dress the same merc the same way. */
export function samePayload(a: LoadoutPayload, b: LoadoutPayload): boolean {
	return (
		writeLoadout(payloadLoadout(a, "")) === writeLoadout(payloadLoadout(b, ""))
	);
}

/** The merc the stage draws for a saved loadout, as the builder draws it. */
export function payloadMerc(
	payload: LoadoutPayload,
	catalog: ClassCatalog
): MercSpec {
	const link = payloadLoadout(payload, "");
	return mercSpec(catalog, link.cls, link.kit, link.held, link.effect);
}

/** Where a saved loadout opens in the builder. */
export function openHref(slug: string): string {
	return `/loadout?tab=tf2&l=${slug}`;
}
