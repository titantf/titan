// Who stands as what in the group photo (#1354): every guest's class, team
// and cosmetics, for the ready-made picture and what comes with it for the
// 3D view (apps/web/scripts/thanks-photo). No three.js.

import type { WornClassLook, WornLooks } from "@hype/contracts/worn-look";
import type { ClassCatalog, ItemPick, TfClass } from "@hype/tf-stage";

import type { Guest } from "./group-world";
import { cosmeticsOf, lookNear, type Team } from "./guest-look";
import { GATHERING, type GatheringGuest, GUESTS, guestKey } from "./guests";

const CLASSES: readonly TfClass[] = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
];

/** The name hash stays an unsigned 32-bit number (what `>>> 0` gave). */
const HASH_RANGE = 2 ** 32;

/** A Discord-only guest's class: from their name, the same every visit. */
function classOfName(name: string): TfClass {
	let hash = 0;
	for (const char of name) {
		// Below 2^37 before the wrap: exact in a double, so the same as `>>> 0`.
		hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % HASH_RANGE;
	}
	return CLASSES[hash % CLASSES.length] ?? "scout";
}

/** Runs `work` on every item, `lanes` at a time. */
export async function inLanes<T>(
	items: readonly T[],
	lanes: number,
	work: (item: T) => Promise<void>
): Promise<void> {
	let next = 0;
	const lane = async () => {
		while (next < items.length) {
			const item = items[next] as T;
			next += 1;
			// biome-ignore lint/performance/noAwaitInLoops: a lane takes one item at a time on purpose, so only `lanes` requests run at once
			await work(item).catch(() => undefined);
		}
	};
	await Promise.all(Array.from({ length: lanes }, lane));
}

export interface Dressed {
	cls: TfClass;
	guest: GatheringGuest;
	key: string;
	look: WornClassLook | null;
	team: Team;
}

/** What every guest stands as: their look that night, else their own class. */
export function dressAll(
	looks: ReadonlyMap<string, WornLooks>
): Map<string, Dressed> {
	return new Map(
		GUESTS.map((guest, i): [string, Dressed] => {
			const key = guestKey(guest);
			const look = lookNear(looks.get(key), GATHERING.startedAt);
			const team: Team = look?.team ?? (i % 2 === 0 ? "red" : "blu");
			return [
				key,
				{ cls: look?.class ?? classOfName(guest.name), guest, key, look, team },
			];
		})
	);
}

/** A guest's mark: who stands there, before their cosmetics are known. */
export function bare({ cls, key, team }: Dressed): Guest {
	return { cls, cosmetics: [], key, team };
}

/** Finds a guest's cosmetics, reading each class's catalogue once. */
export function createWardrobe(
	fetchCatalog: (cls: TfClass) => Promise<ClassCatalog>
): (guest: Dressed) => Promise<ItemPick[]> {
	const catalogs = new Map<TfClass, Promise<ClassCatalog | null>>();
	return async ({ cls, look }) => {
		if (!look) {
			return [];
		}
		let pending = catalogs.get(cls);
		if (!pending) {
			pending = fetchCatalog(cls).catch(() => null);
			catalogs.set(cls, pending);
		}
		return cosmeticsOf(await pending, look);
	};
}
