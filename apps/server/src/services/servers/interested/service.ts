// "Interested" (#1922) and the list of who wants to play what (#2202): a
// server, a playlist, a map, a mission, a contract or a record. One row per
// player and target. It ends after `INTERESTED_MS`, when the player joins or
// leaves a server (./ends.ts), or when they switch it off. Who waits in the
// queue for the same thing and the members of its parties count too.
import {
	INTERESTED_MAX,
	INTERESTED_MS,
	INTERESTED_NEEDED,
	INTERESTED_PEOPLE_MAX,
	type InterestedList,
	type InterestedState,
	type InterestedTarget,
	interestedKey,
	parseInterested,
} from "@hype/contracts/interested";
import type { OpenParty } from "@hype/contracts/party";
import { mongoose, ServerInterestModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { HttpError } from "../../../lib/http";
import { loadUserCards, type UserCard } from "../../core/user-cards";
import { openParties } from "../party/open";
import { peopleOf, publicOnly } from "../public-people";
import { tellWhenEnough } from "./fill";
import { findPlace, isPlaying, type Place } from "./places";
import { loadWants } from "./wants";
import { listOrder, stillWanting, takesPart, type Want } from "./wants-rules";

/** Most rows of the list. */
const LIST_MAX = 60;

export interface InterestedPlayer {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** The player who asks; null signed out. */
export type Viewer = { steamId: string; userId: string } | null;

interface Wanted {
	key: string;
	place: Place | null;
	target: InterestedTarget;
	wants: readonly Want[];
}

interface Known {
	cards: ReadonlyMap<string, UserCard>;
	/** When the viewer's own interests end, by target. */
	ends: ReadonlyMap<string, Date>;
	named: ReadonlySet<string>;
	parties: readonly OpenParty[];
	viewer: Viewer;
}

/** The one the player asked already, else one they get into at once. */
const partyFor = (
	parties: readonly OpenParty[],
	key: string
): OpenParty | null => {
	const ours = parties.filter(({ target }) => target === key);
	return (
		ours.find(({ asked }) => asked) ??
		ours.find(({ joinMode }) => joinMode === "open") ??
		ours[0] ??
		null
	);
};

function stateOf(
	{ key, place, target, wants }: Wanted,
	{ cards, ends, named, parties, viewer }: Known
): InterestedState {
	const shown = wants
		.map(({ userId }) => userId)
		.filter((userId) => named.has(userId));
	const on = takesPart(
		wants.find(({ userId }) => userId === viewer?.userId),
		place !== null && viewer !== null && isPlaying(place, viewer.steamId)
	);
	const until = ends.get(key);
	return {
		available: place !== null,
		count: wants.length,
		hidden: wants.length - shown.length,
		href: place?.href ?? "",
		kind: target.kind,
		map: place?.map ?? "",
		mine: until !== undefined,
		needed: place?.needed ?? INTERESTED_NEEDED,
		note: place?.note ?? "",
		on,
		party: on === "party" ? null : partyFor(parties, key),
		people: peopleOf(shown.slice(0, INTERESTED_PEOPLE_MAX), cards),
		target: key,
		title: place?.title ?? "",
		until: until?.toISOString() ?? null,
	};
}

/** The names, faces and parties of all of them in one go. */
async function statesOf(
	wanted: readonly Wanted[],
	viewer: Viewer,
	now: Date
): Promise<InterestedState[]> {
	const ids = [
		...new Set(wanted.flatMap(({ wants }) => wants.map((one) => one.userId))),
	];
	const [named, parties, own] = await Promise.all([
		publicOnly(ids.map((id) => new mongoose.Types.ObjectId(id))),
		openParties(viewer ? viewer.userId : null, now),
		viewer
			? ServerInterestModel.find({
					expiresAt: { $gt: now },
					userId: viewer.userId,
				})
					.select("expiresAt target")
					.lean()
			: [],
	]);
	const known: Known = {
		cards: await loadUserCards(named),
		ends: new Map(own.map((row) => [row.target, row.expiresAt])),
		named: new Set(named),
		parties,
		viewer,
	};
	return wanted.map((one) => stateOf(one, known));
}

const wantedOf = (
	key: string,
	target: InterestedTarget,
	place: Place | null,
	wants: readonly Want[]
): Wanted => ({
	key,
	place,
	target,
	wants: place
		? stillWanting(wants, (steamId) => isPlaying(place, steamId))
		: wants,
});

/** Who wants to play it now. */
export async function readInterest(
	target: InterestedTarget,
	viewer: Viewer,
	now = new Date()
): Promise<InterestedState> {
	const key = interestedKey(target);
	const [place, wants] = await Promise.all([
		findPlace(target, now),
		loadWants(now, { key, viewerId: viewer?.userId }),
	]);
	const [state] = await statesOf(
		[wantedOf(key, target, place, wants.get(key) ?? [])],
		viewer,
		now
	);
	if (!state) {
		throw new HttpError(500, "INTERESTED_STATE", "This did not load.");
	}
	return state;
}

/** Everything players want to play now, but single servers. */
export async function listInterest(
	viewer: Viewer,
	now = new Date()
): Promise<InterestedList> {
	const groups = [...(await loadWants(now, { viewerId: viewer?.userId }))];
	const found = await Promise.all(
		groups.map(async ([key, wants]): Promise<Wanted[]> => {
			const target = parseInterested(key);
			const place =
				target && target.kind !== "server" && (await findPlace(target, now));
			return target && place ? [wantedOf(key, target, place, wants)] : [];
		})
	);
	const wanted = found.flat().filter(({ wants }) => wants.length > 0);
	const states = await statesOf(wanted, viewer, now);
	return {
		items: states
			.map((state, n) => ({
				at: Math.max(...(wanted[n]?.wants ?? []).map(({ at }) => at.getTime())),
				state,
			}))
			.sort(listOrder)
			.slice(0, LIST_MAX)
			.map(({ state }) => state),
	};
}

/** Pressing twice, or on two open pages, leaves one row and one end. */
async function saveInterest(
	target: string,
	{ steamId, userId }: InterestedPlayer,
	now: Date
): Promise<void> {
	try {
		await ServerInterestModel.updateOne(
			{ target, userId },
			{
				$setOnInsert: {
					createdAt: now,
					expiresAt: new Date(now.getTime() + INTERESTED_MS),
					steamId,
					toldAt: null,
				},
			},
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

const viewerOf = ({ steamId, userId }: InterestedPlayer): Viewer => ({
	steamId,
	userId: String(userId),
});

/** The player is interested; with enough of them everybody gets the notice. */
export async function addInterest(
	target: InterestedTarget,
	player: InterestedPlayer,
	now = new Date()
): Promise<InterestedState> {
	const key = interestedKey(target);
	const place = await findPlace(target, now);
	if (!place) {
		throw new HttpError(
			409,
			"INTERESTED_UNAVAILABLE",
			"None of our servers can run this right now."
		);
	}
	if (isPlaying(place, player.steamId)) {
		throw new HttpError(
			409,
			"INTERESTED_PLAYING",
			"You are playing this already."
		);
	}
	const { userId } = player;
	// The database clears ended rows about once a minute.
	await ServerInterestModel.deleteMany({ expiresAt: { $lte: now }, userId });
	const others = await ServerInterestModel.countDocuments({
		target: { $ne: key },
		userId,
	});
	if (others >= INTERESTED_MAX) {
		throw new HttpError(
			409,
			"INTERESTED_TOO_MANY",
			`You can want to play ${INTERESTED_MAX} things at once. Take one back first.`
		);
	}
	// Saved before the count: two who press at the same moment see each other.
	await saveInterest(key, player, now);
	await tellWhenEnough(key, place, now);
	return await readInterest(target, viewerOf(player), now);
}

/** The player switches it off. */
export async function dropInterest(
	target: InterestedTarget,
	player: InterestedPlayer
): Promise<InterestedState> {
	await ServerInterestModel.deleteOne({
		target: interestedKey(target),
		userId: player.userId,
	});
	return await readInterest(target, viewerOf(player));
}
