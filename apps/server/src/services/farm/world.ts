// The farm world: the farms a player can visit, in a fixed order, and one
// farm as a visitor sees it. Reads only: a visit changes nothing and pays
// nothing (watering a friend's crops is ./friends.ts, as before).
//
// Order: farms stand in the order they were started (the plot's `_id`), so a
// farm keeps its place and its neighbours. A farm is in the world once it has
// a harvest; the address of any other farm works too, it is only not listed.
//
// Who is hidden: the rules of the profile page and of blocks. A private
// profile's farm shows to its owner and to moderators only, a banned player's
// to nobody else, and two players who blocked one another do not see each
// other's. A hidden farm answers like one that does not exist.
import type { FarmCropState } from "@hype/contracts/farm";
import { ownedBuildings } from "@hype/contracts/farm-buildings";
import { farmDay } from "@hype/contracts/farm-catalog";
import type {
	FarmNeighbour,
	FarmVisit,
	FarmVisitWater,
	FarmWorldCrop,
	FarmWorldEntry,
	FarmWorldPage,
} from "@hype/contracts/farm-world";
import {
	FarmFriendWaterModel,
	FarmPlotModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { cursorFilter, encodeCursor } from "@hype/db/lib/pagination";

import { bannedAmong } from "../core/bans";
import { codedPrefix, typedSteamId } from "../core/player-words";
import {
	FOLDED,
	foldedPrefix,
	orWhenSlow,
	SEARCH_MAX_TIME_MS,
	withSearchSlot,
} from "../core/text-search";
import { blockedEitherWay } from "../social/block-checks";
import { friendsSince } from "../social/follows";
import { canViewProfile } from "../social/profiles";
import type { Viewer } from "../social/viewer";
import {
	addNameTags,
	PLAYER_PROJECTION,
	type ProfileLean,
	playerRef,
} from "../stats/player-ref";
import {
	BED_FIELDS,
	type Beds,
	bedsOf,
	cropsOf,
	leadCrop,
	soilOf,
} from "./crops";
import { FARM_ERRORS } from "./errors";
import { wateringFrom } from "./friends";
import { type ObjectId, type Plot, toObjectId } from "./plot";
import { cropState } from "./state";

/** The only plot fields a visit reads: nothing of what the owner holds. */
const WORLD_FIELDS = {
	...BED_FIELDS,
	buildings: 1,
	harvests: 1,
	userId: 1,
} as const;
/** Farms in the world: at least one crop collected. */
const IN_WORLD = { harvests: { $gt: 0 } } as const;
/** Before every plot, so each read has a range on `_id`. */
const START = new mongoose.Types.ObjectId("0".repeat(24));

/** Times a page reads on to fill the places of hidden farms. */
const PAGE_ROUNDS = 4;
/** Farms looked at for a neighbour, and how often. */
const NEIGHBOUR_BATCH = 8;
const NEIGHBOUR_ROUNDS = 4;
/** Players a name search looks through for farms. */
const SEARCH_OWNERS = 1000;

type WorldPlot = Beds & Pick<Plot, "_id" | "buildings" | "harvests" | "userId">;

interface WorldProfile extends ProfileLean {
	settings?: { privateProfile?: boolean; timezone?: string | null } | null;
}

export interface FarmWorldQuery {
	cursor?: string;
	limit: number;
	q?: string;
}

/** The profiles of the plots whose farm this viewer may see, by user id. */
async function visibleOwners(
	plots: readonly WorldPlot[],
	viewer: Viewer | null,
	now: Date
): Promise<Map<string, WorldProfile>> {
	const profiles = (
		await ProfileModel.find({ userId: { $in: plots.map((p) => p.userId) } })
			.select({ ...PLAYER_PROJECTION, "settings.privateProfile": 1 })
			.limit(plots.length)
			.lean<WorldProfile[]>()
			.exec()
	).filter((profile) => canViewProfile(profile, viewer));
	const [banned, blocked] = await Promise.all([
		bannedAmong(profiles, now),
		blockedEitherWay(
			viewer?.id,
			profiles.map((profile) => profile.userId)
		),
	]);
	const visible = profiles.filter((profile, i) => {
		const id = String(profile.userId);
		return id === viewer?.id || !(banned[i] || blocked.has(id));
	});
	return new Map(visible.map((p) => [String(p.userId), p]));
}

interface WorldRead {
	/** The farms of this read the viewer may see, in order. */
	farms: { plot: WorldPlot; profile: WorldProfile }[];
	/** The last farm looked at, shown or hidden; null when there was none. */
	last: ObjectId | null;
	/** Whether there are farms after `last`. */
	more: boolean;
}

/** Looks at the next `take` farms of the world that match `filter`. */
async function readWorld(
	filter: Record<string, unknown>,
	direction: 1 | -1,
	take: number,
	viewer: Viewer | null,
	now: Date,
	maxTimeMS = 0
): Promise<WorldRead> {
	const found = await FarmPlotModel.find({ ...IN_WORLD, ...filter })
		.select(WORLD_FIELDS)
		.sort({ _id: direction })
		.limit(take + 1)
		.maxTimeMS(maxTimeMS)
		.lean<WorldPlot[]>()
		.exec();
	const plots = found.slice(0, take);
	const last = plots.at(-1)?._id ?? null;
	if (!last) {
		return { farms: [], last, more: false };
	}
	const owners = await visibleOwners(plots, viewer, now);
	const farms = plots.flatMap((plot) => {
		const profile = owners.get(String(plot.userId));
		return profile ? [{ plot, profile }] : [];
	});
	return { farms, last, more: found.length > take };
}

const worldCrop = ({
	bed,
	id,
	name,
	need,
	stage,
}: FarmCropState): FarmWorldCrop => ({ bed, id, name, need, stage });

const worldEntry = (
	plot: WorldPlot,
	profile: WorldProfile
): FarmWorldEntry => ({
	beds: bedsOf(plot),
	crops: cropsOf(plot).map((crop) => worldCrop(cropState(plot, crop))),
	harvests: plot.harvests,
	player: playerRef(profile),
});

/** One page of the farms that match `filter`, from the cursor on. */
async function worldPage(
	filter: Record<string, unknown>,
	{ cursor, limit }: Pick<FarmWorldQuery, "cursor" | "limit">,
	viewer: Viewer | null,
	now: Date,
	maxTimeMS?: number
): Promise<FarmWorldPage> {
	const shown: WorldRead["farms"] = [];
	let range: Record<string, unknown> = {
		_id: { $gt: START },
		...cursorFilter(cursor, "_id", 1),
	};
	let nextCursor: string | null = null;
	for (let round = 0; round < PAGE_ROUNDS; round += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each read starts where the last one ended
		const { farms, last, more } = await readWorld(
			{ ...filter, ...range },
			1,
			limit - shown.length,
			viewer,
			now,
			maxTimeMS
		);
		shown.push(...farms);
		nextCursor = last && more ? encodeCursor(String(last), last) : null;
		if (!nextCursor || shown.length >= limit) {
			break;
		}
		range = { _id: { $gt: last } };
	}
	const rows = shown.map(({ plot, profile }) => ({
		entry: worldEntry(plot, profile),
		profile,
	}));
	await addNameTags(
		rows.map(({ entry, profile }) => ({ player: entry.player, profile }))
	);
	return { items: rows.map(({ entry }) => entry), nextCursor };
}

/** Players by the start of their name, or the one with this SteamID. */
async function ownersNamed(q: string): Promise<ObjectId[]> {
	const steamId = typedSteamId(q);
	const searches = steamId
		? [ProfileModel.find({ steamId })]
		: [
				ProfileModel.find({ name: foldedPrefix(q) }).collation(FOLDED),
				ProfileModel.find(codedPrefix(q)),
			];
	const owners = await Promise.all(
		searches.map((search) =>
			search
				.select("userId")
				.limit(SEARCH_OWNERS)
				.maxTimeMS(SEARCH_MAX_TIME_MS)
				.lean<{ userId: ObjectId }[]>()
				.exec()
		)
	);
	return owners.flat().map((owner) => owner.userId);
}

/** The farms of the world, oldest first, or those of players named `q…`. */
export async function listWorld(
	{ q, ...page }: FarmWorldQuery,
	viewer: Viewer | null,
	now: Date
): Promise<FarmWorldPage> {
	if (!q) {
		return await worldPage({}, page, viewer, now);
	}
	return await withSearchSlot(() =>
		orWhenSlow(
			async () =>
				await worldPage(
					{ userId: { $in: await ownersNamed(q) } },
					page,
					viewer,
					now,
					SEARCH_MAX_TIME_MS
				),
			() => ({ items: [], nextCursor: null })
		)
	);
}

/** The nearest farm before (-1) or after (1) a plot that the viewer may see. */
async function neighbour(
	from: ObjectId,
	direction: 1 | -1,
	viewer: Viewer | null,
	now: Date
): Promise<FarmNeighbour | null> {
	const past = direction === 1 ? "$gt" : "$lt";
	let at = from;
	for (let round = 0; round < NEIGHBOUR_ROUNDS; round += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: reads on only while every farm so far is hidden
		const { farms, last, more } = await readWorld(
			{ _id: { [past]: at } },
			direction,
			NEIGHBOUR_BATCH,
			viewer,
			now
		);
		const [nearest] = farms;
		if (nearest) {
			const { name, steamId } = playerRef(nearest.profile);
			return { name, steamId };
		}
		if (!(last && more)) {
			return null;
		}
		at = last;
	}
	return null;
}

/** Whether the visitor may water here: only friends (follows both ways). */
async function friendWater(
	visitorId: ObjectId,
	ownerId: ObjectId,
	now: Date
): Promise<FarmVisitWater | null> {
	const since = await friendsSince(visitorId, ownerId);
	if (!since) {
		return null;
	}
	const watered = await FarmFriendWaterModel.exists({
		day: farmDay(now),
		giverId: visitorId,
		targetId: ownerId,
	});
	return {
		eligibleAt: wateringFrom(since, now),
		wateredToday: watered !== null,
	};
}

/** One player's farm, to look at. A visit never starts a farm for anybody. */
export async function visitFarm(
	steamId: string,
	viewer: Viewer | null,
	now: Date
): Promise<FarmVisit> {
	const owner = await ProfileModel.findOne({ steamId })
		.select({ userId: 1 })
		.lean<{ userId: ObjectId }>()
		.exec();
	const plot = owner
		? await FarmPlotModel.findOne({ userId: owner.userId })
				.select(WORLD_FIELDS)
				.lean<WorldPlot>()
				.exec()
		: null;
	if (!plot) {
		throw FARM_ERRORS.playerNotFound();
	}
	const owners = await visibleOwners([plot], viewer, now);
	const profile = owners.get(String(plot.userId));
	if (!profile) {
		throw FARM_ERRORS.playerNotFound();
	}
	const mine = viewer?.id === String(plot.userId);
	const player = playerRef(profile);
	const [previous, next, friend] = await Promise.all([
		neighbour(plot._id, -1, viewer, now),
		neighbour(plot._id, 1, viewer, now),
		viewer && !mine
			? friendWater(toObjectId(viewer.id), plot.userId, now)
			: null,
		addNameTags([{ player, profile }]),
	]);
	const lead = leadCrop(plot);
	const beds = bedsOf(plot);
	return {
		beds,
		buildings: ownedBuildings(plot.buildings),
		crop: lead ? cropState(plot, lead) : null,
		crops: cropsOf(plot).map((crop) => cropState(plot, crop)),
		friend,
		harvests: plot.harvests,
		mine,
		next,
		player,
		previous,
		soils: Array.from({ length: beds }, (_, i) => soilOf(plot, i + 1)),
	};
}
