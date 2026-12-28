// The sitemap's smaller collections, each read whole (ids and dates only, in
// `_id` order) and paged in memory: every one is far below 10,000 rows, and
// the page count, the page and its newest date then come from one read.
// Each listing keeps out what its page hides or marks noindex, and builds the
// id the page's canonical URL is made of.
import type { SitemapCollection } from "@hype/contracts/seo-sitemap";
import { isShownItemType } from "@hype/contracts/shop-categories";
import {
	CalendarPostModel,
	CampaignModel,
	EventModel,
	ForumCategoryModel,
	ForumThreadModel,
	GameServerModel,
	GuildModel,
	MapEntryModel,
	NovusMissionCompletionModel,
	PlayerContractModel,
	PUBLIC_TOPIC,
	StoreItemModel,
	SupportTopicModel,
	VoteModel,
	WorkshopCollectionModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import type { Types } from "mongoose";

import { catalogNames } from "../item-catalog";
import { loadPoolMaps } from "../maps/catalog";
import { mapKey } from "../maps/keys";
import { allTimePlay } from "../maps/list";
import { loadLibrary } from "../maps/list-sources";
import { marketBlockReason, type TradableDef } from "../market/tradable";
import { listedCampaigns } from "../progression/battlepass";
import { LISTED_SERVERS } from "../servers/servers-live";
import { missionId, RANKED, type SavedAs } from "../stats/mission-records";
import { newestDate } from "./sitemap-dates";

/** One listed page before paging: its URL id and last change. */
export interface SourceRow {
	id: string;
	lastModified: Date;
}

export type SmallCollection = Exclude<SitemapCollection, "profiles">;

interface Dated {
	_id: Types.ObjectId;
	createdAt?: Date | null;
	updatedAt?: Date | null;
}

/** Soft-deleted rows read `deleted: true`; old rows may lack the field. */
const NOT_DELETED = { $in: [false, null] };

/** Last change of a row from the given dates, else its timestamps. */
const changed = (row: Dated, ...dates: (Date | null | undefined)[]): Date =>
	newestDate(...dates, row.updatedAt) ??
	row.createdAt ??
	row._id.getTimestamp();

const byId = (row: Dated): SourceRow => ({
	id: String(row._id),
	lastModified: changed(row),
});

const TIMESTAMPS = { createdAt: 1, updatedAt: 1 } as const;

async function forumThreads(): Promise<SourceRow[]> {
	const rows = await ForumThreadModel.find(
		{ deleted: 0 },
		{ createdAt: 1, editedAt: 1, lastActivityAt: 1 }
	)
		.sort({ _id: 1 })
		.lean<(Dated & { editedAt?: Date; lastActivityAt?: Date })[]>();
	return rows.map((r) => ({
		id: String(r._id),
		lastModified:
			newestDate(r.lastActivityAt, r.editedAt) ??
			r.createdAt ??
			r._id.getTimestamp(),
	}));
}

/** Categories that tag a visible thread; the newest activity among them. */
async function forumCategories(): Promise<SourceRow[]> {
	const [categories, activity] = await Promise.all([
		ForumCategoryModel.find({}, { _id: 1 })
			.sort({ _id: 1 })
			.lean<{ _id: Types.ObjectId }[]>(),
		ForumThreadModel.aggregate<{ _id: Types.ObjectId; at: Date }>([
			{ $match: { deleted: 0 } },
			{ $project: { at: "$lastActivityAt", tagIds: 1 } },
			{ $unwind: "$tagIds" },
			{ $group: { _id: "$tagIds", at: { $max: "$at" } } },
		]),
	]);
	const newest = new Map(activity.map((a) => [String(a._id), a.at]));
	return categories.flatMap((c) => {
		const at = newest.get(String(c._id));
		return at ? [{ id: String(c._id), lastModified: at }] : [];
	});
}

/** Store items the market lists (unmarketable ones are not for sale). */
async function items(): Promise<SourceRow[]> {
	const rows = await StoreItemModel.find(
		{ isMarketable: { $ne: false } },
		{ ...TIMESTAMPS, function: 1, isMarketable: 1, type: 1 }
	)
		.sort({ _id: 1 })
		.lean<(Dated & TradableDef)[]>();
	return rows
		.filter(
			(row) =>
				isShownItemType(row.type ?? "") && marketBlockReason(row) === null
		)
		.map(byId);
}

/** Every item with a page in the Item Catalog, by the slug of its page. */
async function catalogItems(): Promise<SourceRow[]> {
	const [shown, rows] = await Promise.all([
		catalogNames(),
		StoreItemModel.find({}, TIMESTAMPS).lean<Dated[]>(),
	]);
	const dates = new Map(rows.map((row) => [String(row._id), changed(row)]));
	return shown.flatMap(({ id, slug }) => {
		const lastModified = dates.get(id);
		return lastModified ? [{ id: slug, lastModified }] : [];
	});
}

/** Servers the browser shows (a disabled one is hidden). */
async function servers(): Promise<SourceRow[]> {
	const rows = await GameServerModel.find(LISTED_SERVERS, {
		...TIMESTAMPS,
		lastHeartbeatAt: 1,
	})
		.sort({ _id: 1 })
		.lean<(Dated & { lastHeartbeatAt?: Date | null })[]>();
	return rows.map((r) => ({
		id: String(r._id),
		lastModified: changed(r, r.lastHeartbeatAt),
	}));
}

/** Listed battle passes by slug; one changes again when it starts. */
async function battlepasses(): Promise<SourceRow[]> {
	const now = new Date();
	const rows = await CampaignModel.find(listedCampaigns(now), {
		...TIMESTAMPS,
		slug: 1,
		startsAt: 1,
	})
		.sort({ _id: 1 })
		.lean<(Dated & { slug?: string | null; startsAt?: Date | null })[]>();
	return rows.flatMap((r) =>
		r.slug
			? [
					{
						id: r.slug,
						lastModified: changed(
							r,
							r.startsAt && r.startsAt <= now ? r.startsAt : null
						),
					},
				]
			: []
	);
}

/** From one hour of play a map's page names it (web: seo-schema-workshop.ts). */
const MAP_PLAY_SECONDS = 3600;

interface MapRecord extends Dated {
	description?: string | null;
	name: string;
	rating?: { count?: number | null } | null;
}

/**
 * Every map whose page says something: at least an hour of play, a rating or a
 * write-up (the others are noindex). They come from the library (one per name,
 * the newest row), the servers' map pools and the map database's records, by
 * the name the map cards link to. A map only a pool has is as old as the pool:
 * a save of the pool changes nothing on its page.
 */
async function maps(): Promise<SourceRow[]> {
	const [library, pools, entries, { seconds }] = await Promise.all([
		loadLibrary(),
		loadPoolMaps(),
		MapEntryModel.find(
			{},
			{ ...TIMESTAMPS, description: 1, name: 1, "rating.count": 1 }
		)
			.sort({ _id: 1 })
			.lean<MapRecord[]>(),
		allTimePlay(),
	]);
	const told = new Set(
		entries
			.filter((e) => e.description?.trim() || (e.rating?.count ?? 0) > 0)
			.map((e) => mapKey(e.name))
	);
	const byKey = new Map<string, SourceRow>();
	for (const map of library) {
		byKey.set(mapKey(map.name), { id: map.name, lastModified: map.addedAt });
	}
	for (const { name, since } of pools) {
		if (!byKey.has(mapKey(name))) {
			byKey.set(mapKey(name), { id: name, lastModified: since });
		}
	}
	for (const entry of entries) {
		const key = mapKey(entry.name);
		const known = byKey.get(key);
		const at = changed(entry);
		if (known) {
			known.lastModified = newestDate(known.lastModified, at) ?? at;
		} else if (key) {
			byKey.set(key, { id: entry.name, lastModified: at });
		}
	}
	return [...byKey]
		.filter(
			([key]) => told.has(key) || (seconds.get(key) ?? 0) >= MAP_PLAY_SECONDS
		)
		.map(([, row]) => row)
		.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Guilds by tag. */
async function guilds(): Promise<SourceRow[]> {
	const rows = await GuildModel.find({}, { ...TIMESTAMPS, tag: 1 })
		.sort({ _id: 1 })
		.lean<(Dated & { tag: string })[]>();
	return rows.map((r) => ({ id: r.tag, lastModified: changed(r) }));
}

/** Submissions, less those a moderator closed (their page is noindex). */
async function workshop(): Promise<SourceRow[]> {
	const rows = await WorkshopSubmissionModel.find(
		{ deleted: NOT_DELETED, result: { $ne: "closed_mod" } },
		TIMESTAMPS
	)
		.sort({ _id: 1 })
		.lean<Dated[]>();
	return rows.map(byId);
}

/** Public collections (an unlisted one is noindex). */
async function workshopCollections(): Promise<SourceRow[]> {
	const rows = await WorkshopCollectionModel.find(
		{ deleted: NOT_DELETED, visibility: "public" },
		TIMESTAMPS
	)
		.sort({ _id: 1 })
		.lean<Dated[]>();
	return rows.map(byId);
}

/** Live player contracts (the page of any other one is noindex). */
async function workshopContracts(): Promise<SourceRow[]> {
	const rows = await PlayerContractModel.find({ status: "live" }, TIMESTAMPS)
		.sort({ _id: 1 })
		.lean<Dated[]>();
	return rows.map(byId);
}

async function votes(): Promise<SourceRow[]> {
	const rows = await VoteModel.find({ deleted: NOT_DELETED }, TIMESTAMPS)
		.sort({ _id: 1 })
		.lean<Dated[]>();
	return rows.map(byId);
}

/** Public support topics (#166); one its owner or staff made private is out. */
async function supportTopics(): Promise<SourceRow[]> {
	const rows = await SupportTopicModel.find(PUBLIC_TOPIC, {
		...TIMESTAMPS,
		number: 1,
	})
		.sort({ _id: 1 })
		.lean<(Dated & { number: number })[]>();
	return rows.map((r) => ({ id: String(r.number), lastModified: changed(r) }));
}

/**
 * Approved events, the root of each series only: an occurrence's page shows
 * the same event as its root.
 */
async function events(): Promise<SourceRow[]> {
	const rows = await EventModel.find(
		{ deleted: NOT_DELETED, parentId: null, pending: NOT_DELETED },
		TIMESTAMPS
	)
		.sort({ _id: 1 })
		.lean<Dated[]>();
	return rows.map(byId);
}

async function calendar(): Promise<SourceRow[]> {
	const rows = await CalendarPostModel.find(
		{ visible: true },
		{ ...TIMESTAMPS, publishedAt: 1 }
	)
		.sort({ _id: 1 })
		.lean<(Dated & { publishedAt?: Date | null })[]>();
	return rows.map((r) => ({
		id: String(r._id),
		lastModified: changed(r, r.publishedAt),
	}));
}

/**
 * MvM missions with a ranked run, by the id of their board, which changes with
 * every run. A mission nobody finished has an empty board and is left out.
 */
async function mvmMissions(): Promise<SourceRow[]> {
	const rows = await NovusMissionCompletionModel.aggregate<{
		_id: SavedAs;
		at: Date;
	}>([
		{ $match: { ...RANKED, map: { $gt: "" } } },
		{
			$group: {
				_id: { map: "$map", popfile: "$popfile" },
				at: { $max: "$completedAt" },
			},
		},
	]);
	const byMission = new Map<string, Date>();
	for (const { _id, at } of rows) {
		const id = missionId(_id);
		// A mission saved under two names has two rows.
		byMission.set(id, newestDate(byMission.get(id), at) ?? at);
	}
	return [...byMission]
		.map(([id, lastModified]) => ({ id, lastModified }))
		.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The reader of every collection but the profiles (./sitemap-profiles). */
export const SMALL_SOURCES: Readonly<
	Record<SmallCollection, () => Promise<SourceRow[]>>
> = {
	battlepasses,
	calendar,
	"catalog-items": catalogItems,
	events,
	"forum-categories": forumCategories,
	"forum-threads": forumThreads,
	guilds,
	items,
	maps,
	"mvm-missions": mvmMissions,
	servers,
	"support-topics": supportTopics,
	votes,
	workshop,
	"workshop-collections": workshopCollections,
	"workshop-contracts": workshopContracts,
};
