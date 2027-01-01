// Whom `!dm <name>` means when no player on the server fits (#1967): players
// they wrote with, players online elsewhere, then every Titan player whose
// name starts with it. It answers one player only when it can be nobody else.
import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";
import { ConversationModel, type mongoose, ProfileModel } from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import type { GameMessageFindResponse } from "@hype/game-contract";

import {
	inGameName,
	pickedPeople,
	publicPeople,
} from "../../../chat/mention-people";
import {
	FOLDED,
	foldedPrefix,
	orWhenSlow,
	SEARCH_MAX_TIME_MS,
	withSearchSlot,
} from "../../../core/text-search";
import { writerOf } from "./conversations";

type ObjectId = mongoose.Types.ObjectId;

/** One page of the menu that asks who is meant. */
const SHOWN = 7;
/** Latest conversations searched by name. */
const PARTNERS = 200;
const STRANGERS = 20;

/** The short forms. A bare number is a name here, never an account number. */
const STEAM_ID_RE = /^(?:STEAM_[0-5]:[01]:\d+|\[?U:1:\d+\]?)$/iu;
const MARKS_RE = /\p{M}/gu;

/** Case and accents do not matter, as in the website's search. */
const fold = (text: string): string =>
	text.normalize("NFD").replace(MARKS_RE, "").toLowerCase();

interface Found {
	exact: boolean;
	/** Someone they wrote with or who is online, not just any player. */
	near: boolean;
	steamId: string;
}

async function partnersOf(userId: ObjectId) {
	const rows = await ConversationModel.find({ userId }, { partnerId: 1 })
		.sort({ lastAt: -1, _id: -1 })
		.limit(PARTNERS)
		.lean<{ partnerId: ObjectId }[]>();
	const profiles = await ProfileModel.find(
		{ userId: { $in: rows.map((row) => row.partnerId) } },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	return await pickedPeople(profiles.map((row) => row.steamId));
}

/** Null when the search ran out of time: then nobody is certain. */
const strangers = (q: string) =>
	withSearchSlot(() =>
		orWhenSlow<{ name?: string | null; steamId: string }[] | null>(
			() =>
				ProfileModel.find(
					{ name: foldedPrefix(q), userId: { $ne: null } },
					{ name: 1, steamId: 1 }
				)
					.collation(FOLDED)
					.sort({ name: 1 })
					.limit(STRANGERS)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean<{ name?: string | null; steamId: string }[]>(),
			() => null
		)
	);

/** The one player `found` can mean: never a stranger over a known player. */
function onlyOne(found: readonly Found[]): string | null {
	const exact = found.filter((row) => row.exact);
	const near = found.filter((row) => row.near);
	const [first] = exact.length > 0 ? exact : found;
	if (!first || exact.length > 1) {
		return null;
	}
	if (exact.length === 1) {
		return first.near || near.length === 0 ? first.steamId : null;
	}
	return found.length === 1 ? first.steamId : null;
}

async function named(
	steamIds: readonly string[]
): Promise<GameMessageFindResponse["items"]> {
	const rows = await ProfileModel.find(
		{ steamId: { $in: [...steamIds] }, userId: { $ne: null } },
		{ name: 1, steamId: 1 }
	).lean<{ name?: string | null; steamId: string }[]>();
	const names = new Map(rows.map((row) => [row.steamId, row.name ?? ""]));
	return steamIds.flatMap((steamId) => {
		const name = names.get(steamId);
		return name === undefined
			? []
			: [{ name: inGameName(name) || steamId, steamId }];
	});
}

export async function findMessagePlayers(
	steamId: string,
	q: string
): Promise<GameMessageFindResponse> {
	if (STEAM_ID_RE.test(q) || isSteamId64(q)) {
		const id = tryToSteamId64(q);
		const items = id && id !== steamId ? await named([id]) : [];
		return { items, match: items[0]?.steamId ?? null };
	}
	const wanted = fold(q);
	const [partners, online, others] = await Promise.all([
		partnersOf(await writerOf(steamId)),
		publicPeople(),
		strangers(q),
	]);
	const found = new Map<string, Found>();
	const add = (id: string, names: readonly string[], near: boolean) => {
		const folded = names.map(fold);
		if (
			id === steamId ||
			found.has(id) ||
			!folded.some((name) => (near ? name.includes(wanted) : true))
		) {
			return;
		}
		found.set(id, { exact: folded.includes(wanted), near, steamId: id });
	};
	for (const person of [...partners, ...online]) {
		add(person.steamId, person.names, true);
	}
	for (const row of others ?? []) {
		add(row.steamId, [inGameName(row.name ?? "")], false);
	}
	const all = [...found.values()];
	const sorted = [
		...all.filter((row) => row.exact),
		...all.filter((row) => !row.exact),
	];
	const items = await named(sorted.slice(0, SHOWN).map((row) => row.steamId));
	const match = others ? onlyOne(all) : null;
	return {
		items,
		match: items.some((item) => item.steamId === match) ? match : null,
	};
}
