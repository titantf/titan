"use client";

// "Fetch my loadout": one press puts what the player has equipped in TF2 on
// the class that is open, and every class picked after it opens in its own
// equipped items, until the builder starts over. A read that fails changes
// nothing in the builder.

import type { PlayerEquipped } from "@hype/contracts/tf2-steam";
import type { TfClass } from "@hype/tf-stage";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { toast } from "@/lib/toast";

import type { LoadoutLink } from "../loadout-link";
import {
	emptyTrouble,
	equippedLoadout,
	fetchEquipped,
	type TroubleId,
	troubleOf,
} from "./equipped-loadout";

export interface SteamLoadout {
	/** What Steam said is equipped; null until a fetch works. */
	equipped: PlayerEquipped | null;
	fetch: () => void;
	fetching: boolean;
	/** Lets go of the fetched items: classes open in their starter kit again. */
	forget: () => void;
	/** Opens a class, in its fetched items when there are any. */
	pickClass: (cls: TfClass) => void;
	/** Why the last fetch brought nothing; null when it did. */
	trouble: TroubleId | null;
}

export function useSteamLoadout({
	loadout,
	open,
	setClass,
}: {
	loadout: LoadoutLink;
	open: (loadout: LoadoutLink) => void;
	setClass: (cls: TfClass) => void;
}): SteamLoadout {
	const [equipped, setEquipped] = useState<PlayerEquipped | null>(null);
	const [trouble, setTrouble] = useState<TroubleId | null>(null);

	const fill = (next: PlayerEquipped) => {
		const before = { equipped, loadout };
		setEquipped(next);
		open(equippedLoadout(next, loadout.cls, loadout.name));
		const undo = {
			action: {
				label: "Undo",
				onClick: () => {
					setEquipped(before.equipped);
					open(before.loadout);
				},
			},
		};
		if (next.stale) {
			toast.warning("Steam isn't answering. This is an older read.", undo);
		} else {
			toast.success("Your TF2 loadout is in the builder.", undo);
		}
	};

	const { isPending, mutate } = useMutation({
		// A read: a failed one leaves no balance or list to load again.
		meta: { refreshed: true },
		mutationFn: () => fetchEquipped(),
		onError: (error) => setTrouble(troubleOf(error)),
		onSuccess: (next) => {
			const empty = emptyTrouble(next);
			setTrouble(empty);
			if (!empty) {
				fill(next);
			}
		},
	});

	return {
		equipped,
		fetch: () => mutate(),
		fetching: isPending,
		forget: () => {
			setEquipped(null);
			setTrouble(null);
		},
		pickClass: (cls) => {
			if (equipped && cls !== loadout.cls) {
				open(equippedLoadout(equipped, cls, loadout.name));
			} else {
				setClass(cls);
			}
		},
		trouble,
	};
}
