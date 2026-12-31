"use client";

// The Randomize button of a TF2 loadout (#1660). It deals every item TF2 has,
// or only those in the player's own Steam backpack, and puts them on the merc
// as if they were picked by hand.

import type { OwnedItem } from "@hype/contracts/tf2-trading";
import {
	type ClassCatalog,
	DEFAULT_ASSET_BASE,
	fetchCatalog,
	type TfClass,
} from "@hype/tf-stage";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { RandomizeButton } from "@/components/studio/randomize/randomize-button";
import { RollChoices } from "@/components/studio/randomize/roll-choices";
import { useKeptChoice } from "@/components/studio/randomize/use-kept";
import { useRollUndo } from "@/components/studio/randomize/use-roll-undo";
import { useMe } from "@/hooks/use-me";
import { makeDice } from "@/lib/randomize/dice";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { ownBackpack } from "@/lib/tf2/trading";
import { toast } from "@/lib/toast";

import { CLASSES, classTitle } from "../classes";
import { useTauntsFile } from "../item-look/use-item-look";
import { COSMETIC_SLOTS, type Kit } from "../loadout-kit";
import { type LoadoutLink, writeLoadout } from "../loadout-link";
import { tradeError } from "../outpost/trade-errors";
import { OUTPOST_KEY } from "../outpost/use-trades";
import { withNormal } from "../random-slots";
import { withTaunts } from "../taunt-catalog";
import {
	COLOURS,
	type ColourId,
	hatSlot,
	LOADOUT_PARTS,
	type LoadoutPart,
	rollClass,
	rollKit,
	THEMES,
	type ThemeId,
	takesPaint,
} from "./roll-loadout";

const ITEMS = [
	{ id: "all", name: "Every item" },
	{ id: "own", name: "Only mine" },
] as const;

const COLOUR_IDS = COLOURS.map(({ id }) => id) as [ColourId, ...ColourId[]];
const THEME_IDS = THEMES.map(({ id }) => id) as [ThemeId, ...ThemeId[]];
const CLASS_IDS = CLASSES.map(({ id }) => id);

/** A minute, as the outpost's backpack picker keeps it. */
const FRESH_MS = 60_000;

/** What a loadout puts on, without how it is shown. */
const worn = (loadout: LoadoutLink): string =>
	writeLoadout({ ...loadout, held: "primary", name: "", team: "red" });

/** Why these parts can't be rolled as things stand; null when they can. */
function refusal(
	parts: ReadonlySet<LoadoutPart>,
	catalog: ClassCatalog,
	kit: Kit,
	own: boolean
): string | null {
	const only = (part: LoadoutPart) => parts.size === 1 && parts.has(part);
	const looks = [...parts].every(
		(part) => part === "paint" || part === "unusual"
	);
	if (own && looks) {
		return "Your own items keep their own paint and effect.";
	}
	if (only("paint") && !takesPaint(catalog, kit)) {
		return "Nothing this merc wears takes paint.";
	}
	if (only("unusual") && !hatSlot(catalog, kit)) {
		return "Only a hat can be Unusual. Put one on first.";
	}
	return null;
}

const didNotLoad = (cls: TfClass): string =>
	`${classTitle(cls)}'s items didn't load. Try again.`;

const NAMES: Readonly<Record<LoadoutPart, string>> = {
	class: "class",
	cosmetics: "cosmetics",
	paint: "paint",
	unusual: "effect",
	weapons: "weapons",
};

function rolledWords(parts: ReadonlySet<LoadoutPart>, cls: TfClass): string {
	if (parts.has("class")) {
		return parts.size > 1
			? `A new loadout for ${classTitle(cls)}.`
			: `Now it's ${classTitle(cls)}.`;
	}
	const [first, ...rest] = [...parts].map((part) => NAMES[part]);
	const last = rest.pop();
	const list = last ? `${[first, ...rest].join(", ")} and ${last}` : `${first}`;
	return `New ${list} for ${classTitle(cls)}.`;
}

export function LoadoutRandomizer({
	backTo,
	catalog,
	className,
	kit,
	loadout,
	noKeys,
	open,
	parts: offered = LOADOUT_PARTS,
}: {
	/** This loadout's address, for the way back from Steam sign-in. */
	backTo: string;
	/** Null while the class's items load. Without it they load on a press. */
	catalog?: ClassCatalog | null;
	className?: string;
	/** What the merc wears: his picks, or what he walked in with. */
	kit: Kit;
	loadout: LoadoutLink;
	/** On a page that saves a roll at once. */
	noKeys?: boolean;
	open: (loadout: LoadoutLink) => void;
	/** What can be rolled here. */
	parts?: readonly (typeof LOADOUT_PARTS)[number][];
}) {
	const { data: me } = useMe();
	const client = useQueryClient();
	const [items, setItems] = useKeptChoice("loadout.items", ["all", "own"]);
	const [colour, setColour] = useKeptChoice("loadout.colour", COLOUR_IDS);
	const [theme, setTheme] = useKeptChoice("loadout.theme", THEME_IDS);
	// Only another class puts the taunts on again.
	const { data: taunts } = useTauntsFile(
		offered.some(({ id }) => id === "class")
	);
	const own = items === "own" && Boolean(me);
	const rolls = useRollUndo(
		loadout,
		(before) => open({ ...before, name: loadout.name, team: loadout.team }),
		(a, b) => worn(a) === worn(b)
	);
	// Items may have to load first; what was changed meanwhile stands. Null
	// once this class is no longer on show.
	const latest = useRef<LoadoutLink | null>(loadout);
	useEffect(() => {
		latest.current = loadout;
	});
	useEffect(
		() => () => {
			latest.current = null;
		},
		[]
	);

	const readOwned = async (): Promise<readonly OwnedItem[]> => {
		const backpack = await client.fetchQuery({
			queryFn: () => ownBackpack(),
			queryKey: [...OUTPOST_KEY, "backpack"],
			staleTime: FRESH_MS,
		});
		return backpack.items;
	};

	const deal = (
		parts: ReadonlySet<LoadoutPart>,
		from: ClassCatalog,
		cls: TfClass,
		owned: readonly OwnedItem[] | null
	): string | null => {
		const before = latest.current;
		if (!before) {
			return null;
		}
		const now = before.kit ?? kit;
		const dice = makeDice();
		const next = rollKit({
			catalog: from,
			colour,
			dice,
			kit: now,
			owned,
			parts,
			theme,
		});
		const { random: slots, ...shown } = before;
		// A random slot stays random, with its normal item; not on a new class.
		const random = cls === before.cls ? slots : undefined;
		const after: LoadoutLink = {
			...shown,
			cls,
			effect: "",
			kit: random ? withNormal(next, now, random) : next,
			...(random ? { random } : {}),
		};
		if (worn(before) === worn(after)) {
			toast.info(`You own nothing else ${classTitle(cls)} can wear.`);
			return null;
		}
		rolls.rolled(before, after);
		open(after);
		const bare = COSMETIC_SLOTS.every((slot) => !next[slot]);
		return bare && owned && parts.has("cosmetics")
			? `${rolledWords(parts, cls)} You own no cosmetics that fit.`
			: rolledWords(parts, cls);
	};

	const dealLater = async (
		parts: ReadonlySet<LoadoutPart>,
		now: ClassCatalog
	): Promise<string | null> => {
		let owned: readonly OwnedItem[] | null = null;
		try {
			owned = own ? await readOwned() : null;
		} catch (error) {
			toast.error(tradeError(error, "Couldn't read your backpack. Try again."));
			return null;
		}
		if (!parts.has("class")) {
			return deal(parts, now, loadout.cls, owned);
		}
		const cls = rollClass(makeDice(), loadout.cls, CLASS_IDS, owned);
		try {
			const next = await fetchCatalog(DEFAULT_ASSET_BASE, cls);
			return deal(
				parts,
				taunts ? withTaunts(next, taunts, cls) : next,
				cls,
				owned
			);
		} catch {
			toast.error(didNotLoad(cls));
			return null;
		}
	};

	const rollFrom = (
		from: ClassCatalog,
		ids: readonly string[],
		locked: readonly string[]
	) => {
		const parts = new Set(ids as readonly LoadoutPart[]);
		// Kept weapons and cosmetics belong to the class that wears them.
		if (locked.includes("weapons") || locked.includes("cosmetics")) {
			if (parts.size === 1 && parts.has("class")) {
				toast.info("Unlock the weapons and cosmetics to roll another class.");
				return null;
			}
			parts.delete("class");
		}
		const no = refusal(parts, from, latest.current?.kit ?? kit, own);
		if (no) {
			toast.info(no);
			return null;
		}
		return own || parts.has("class")
			? dealLater(parts, from)
			: deal(parts, from, loadout.cls, null);
	};

	const rollLate = async (
		ids: readonly string[],
		locked: readonly string[]
	): Promise<string | null> => {
		let from: ClassCatalog;
		try {
			from = await fetchCatalog(DEFAULT_ASSET_BASE, loadout.cls);
		} catch {
			toast.error(didNotLoad(loadout.cls));
			return null;
		}
		return rollFrom(from, ids, locked);
	};

	const roll = (ids: readonly string[], locked: readonly string[]) => {
		if (catalog === undefined) {
			return rollLate(ids, locked);
		}
		return catalog && rollFrom(catalog, ids, locked);
	};

	return (
		<RandomizeButton
			canUndo={rolls.canUndo}
			className={className}
			disabled={catalog === null}
			noKeys={noKeys}
			onRoll={roll}
			onUndo={rolls.undo}
			parts={offered}
			tool="loadout"
		>
			<RollChoices
				choices={ITEMS}
				label="Items"
				onChange={setItems}
				value={items}
			/>
			{items === "own" && !me ? (
				<p className="text-muted-foreground text-sm">
					<a
						className="font-medium text-foreground underline underline-offset-4"
						href={steamSignInUrl(backTo)}
					>
						Sign in with Steam
					</a>{" "}
					to roll the items you own.
				</p>
			) : null}
			{own ? null : (
				<RollChoices
					choices={COLOURS}
					label="Paint"
					onChange={setColour}
					value={colour}
				/>
			)}
			<RollChoices
				choices={THEMES}
				label="Theme"
				onChange={setTheme}
				value={theme}
			/>
		</RandomizeButton>
	);
}
