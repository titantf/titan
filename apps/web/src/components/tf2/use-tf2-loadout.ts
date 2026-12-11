"use client";

// The builder's loadout, kept in the address: every change rewrites the
// query string in place (no new history entry, no reload), so the address
// is always the share link of what is on screen.

import type { ClassCatalog, ItemPick, TfClass } from "@hype/tf-stage";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Kit, SlotId, WeaponSlot } from "./loadout-kit";
import { isWeaponSlot, starterKit } from "./loadout-kit";
import type { LoadoutLink } from "./loadout-link";
import {
	DEFAULT_CLASS,
	MAX_LOADOUT_NAME,
	readLoadout,
	writeLoadout,
} from "./loadout-link";

function fresh(cls: TfClass): LoadoutLink {
	return { cls, effect: "", held: "primary", kit: null, name: "" };
}

export interface Tf2LoadoutState {
	loadout: LoadoutLink;
	/** Puts a whole loadout on the merc: a saved one, opened by its slug. */
	open: (loadout: LoadoutLink) => void;
	/** Back to what the class walks in with; the name stays. */
	reset: () => void;
	setClass: (cls: TfClass) => void;
	setHeld: (slot: WeaponSlot) => void;
	setName: (name: string) => void;
	/** Puts a pick in a slot, or empties it. The catalog fills in the rest
	 * of the kit the first time a class changes what it walked in with. */
	setSlot: (
		catalog: ClassCatalog,
		slot: SlotId,
		pick: ItemPick | undefined
	) => void;
}

export function useTf2Loadout(): Tf2LoadoutState {
	const params = useSearchParams();
	const [loadout, setLoadout] = useState<LoadoutLink>(
		() => readLoadout(params.toString()) ?? fresh(DEFAULT_CLASS)
	);

	useEffect(() => {
		const query = writeLoadout(loadout, window.location.search);
		if (`?${query}` !== window.location.search) {
			window.history.replaceState(null, "", `?${query}`);
		}
	}, [loadout]);

	const setClass = useCallback((cls: TfClass) => {
		setLoadout((now) =>
			now.cls === cls ? now : { ...fresh(cls), name: now.name }
		);
	}, []);

	const setSlot = useCallback(
		(catalog: ClassCatalog, slot: SlotId, pick: ItemPick | undefined) => {
			setLoadout((now) => {
				const kit: Kit = { ...(now.kit ?? starterKit(catalog, now.cls)) };
				if (pick) {
					// One copy of an item a merc: it moves here from its old slot.
					for (const other of Object.keys(kit) as SlotId[]) {
						if (other !== slot && kit[other]?.defindex === pick.defindex) {
							delete kit[other];
						}
					}
					kit[slot] = pick;
				} else {
					delete kit[slot];
				}
				const held = isWeaponSlot(slot) && pick ? slot : now.held;
				return { ...now, held, kit };
			});
		},
		[]
	);

	const setHeld = useCallback((held: WeaponSlot) => {
		setLoadout((now) => ({ ...now, held }));
	}, []);

	const setName = useCallback((name: string) => {
		setLoadout((now) => ({ ...now, name: name.slice(0, MAX_LOADOUT_NAME) }));
	}, []);

	const reset = useCallback(() => {
		setLoadout((now) => ({ ...fresh(now.cls), name: now.name }));
	}, []);

	return {
		loadout,
		open: setLoadout,
		reset,
		setClass,
		setHeld,
		setName,
		setSlot,
	};
}
