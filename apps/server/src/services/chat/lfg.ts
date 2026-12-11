// Looking-for-group party board (legacy lfg.php).
import type { LfgPartiesResponse, LfgParty } from "@hype/contracts/chat";
import { LFG_PLAYERS_MAX, LFG_PLAYERS_MIN } from "@hype/contracts/chat";
import type { LfgMode, LfgSort, LfgVoice } from "@hype/contracts/chat-lists";
import { ActivityModel, LfgPartyModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import {
	allOf,
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import { peopleByWord } from "../core/list-search-people";
import { searchedRows } from "../core/list-search-total";
import type { ChatAuthor } from "./authors";
import { loadAuthors } from "./authors";
import { ObjectId } from "./db";
import type { ChatActor } from "./emotes";
import { LFG_VISIBLE_MS } from "./format";

/** Tag options, grouped as in the legacy select2 optgroups. */
export const LFG_TAG_GROUPS = [
	{
		label: "Casual",
		tags: [
			"Attack/Defense",
			"Capture the Flag",
			"Control Points",
			"King of the Hill",
			"Payload",
			"Payload Race",
			"Special Delivery",
			"Medieval",
			"Player Destruction",
			"Territorial Control",
			"Mannpower",
			"PASS Time",
			"Others",
		],
	},
	{
		label: "Competitive",
		tags: [
			"Competitive Matchmaking",
			"TF2 Center",
			"TF2 Stadium",
			"PugChamp",
			"FACEit",
		],
	},
	{
		label: "Mann vs Machine",
		tags: [
			"Mann Up",
			"Boot Camp",
			"Community MvM",
			"Machine Attacks",
			"Titanium Tank",
		],
	},
	{
		label: "Community",
		tags: [
			"Orange",
			"Trading",
			"Jumping",
			"Surfing",
			"Deathmatch",
			"Versus Saxton Hale",
			"Freak Fortress",
			"Mario Kart",
			"Dodgeball",
			"Slender",
			"Deathrun",
			"Training",
			"Arena",
			"Jailbreak",
			"MGE",
			"Achievement",
			"Zombies",
			"TF2Ware",
			"Gungame",
			"Prop Hunt",
			"x10",
			"x20",
			"x50",
			"x100",
			"x1000",
			"Randomizer",
			"Stop that Tank!",
			"Class Wars",
			"Balloon Race",
			"Custom Weapons",
			"Uber Upgrades",
			"Fort Wars",
			"Smash Bros",
			"Tower Defense",
			"Crazy Maps",
		],
	},
] as const;

export const LFG_TAGS: readonly string[] = LFG_TAG_GROUPS.flatMap(
	(g) => g.tags
);
const TAG_SET = new Set(LFG_TAGS);

export {
	LFG_PLAYERS_DEFAULT,
	LFG_PLAYERS_MAX,
	LFG_PLAYERS_MIN,
} from "@hype/contracts/chat";

export type LfgPartyDto = LfgParty<Date>;

interface PartyRow {
	_id: ObjectId;
	createdAt: Date;
	description?: string;
	players: number;
	steamId: string;
	tags?: string[];
	title: string;
	voice?: boolean;
}

/** Party fields a search reads (the leader's name is matched separately). */
const PARTY_SEARCH_FIELDS = ["title", "description", "tags", "steamId"];

/** Field and direction of each order (ties by `_id` the same way). */
const PARTY_SORT: Record<
	LfgSort,
	{ dir: 1 | -1; field: "createdAt" | "players" }
> = {
	newest: { dir: -1, field: "createdAt" },
	oldest: { dir: 1, field: "createdAt" },
	players: { dir: -1, field: "players" },
};

/** The tags of each `?mode=` group. */
const MODE_TAGS: Record<LfgMode, readonly string[]> = {
	casual: LFG_TAG_GROUPS[0].tags,
	community: LFG_TAG_GROUPS[3].tags,
	competitive: LFG_TAG_GROUPS[1].tags,
	mvm: LFG_TAG_GROUPS[2].tags,
};

export interface PartyListQuery {
	cursor?: string;
	limit: number;
	/** Parties with any tag of this group. */
	mode?: LfgMode;
	q?: string;
	sort?: LfgSort;
	voice?: LfgVoice;
}

/**
 * Parties created in the last 6 hours (cursor-paginated; newest first, oldest
 * first or most players first). `q` keeps parties with every word in the
 * title, description, a tag (game mode) or the leader's name or SteamID;
 * `mode` and `voice` filter by tag group and voice chat. The 6 hour window
 * bounds every scan.
 */
export async function listParties(
	query: PartyListQuery,
	now = new Date()
): Promise<LfgPartiesResponse<Date>> {
	const recent = {
		createdAt: { $gt: new Date(now.getTime() - LFG_VISIBLE_MS) },
		...(query.mode ? { tags: { $in: MODE_TAGS[query.mode] } } : {}),
		...(query.voice ? { voice: query.voice === "required" } : {}),
	};
	const { dir, field } = PARTY_SORT[query.sort ?? "newest"];
	const words = searchWords(query.q);
	const { docs, total } = await underSearchCap(words, async () => {
		const leaders =
			words.length > 0
				? await LfgPartyModel.distinct("steamId", recent).maxTimeMS(
						LIST_SEARCH_MAX_TIME_MS
					)
				: [];
		const people = await peopleByWord(words, leaders, "steamId");
		const filter = allOf(
			recent,
			rowWordsFilter(words, {
				fields: PARTY_SEARCH_FIELDS,
				people,
				peopleFields: ["steamId"],
			})
		);
		return await searchedRows(words, query.cursor, {
			count: () =>
				LfgPartyModel.countDocuments(filter).maxTimeMS(LIST_SEARCH_MAX_TIME_MS),
			rows: () =>
				LfgPartyModel.find(
					allOf(filter, cursorFilter(query.cursor, field, dir))
				)
					.sort({ [field]: dir, _id: dir })
					.limit(query.limit + 1)
					.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
					.lean<PartyRow[]>(),
		});
	});
	const page = cursorPage(docs, query.limit, (d) => ({
		id: d._id,
		v: d[field],
	}));
	const leaders = await loadAuthors(page.items.map((r) => r.steamId));
	const items = page.items.map((r) => ({
		createdAt: r.createdAt,
		description: r.description ?? "",
		expiresAt: new Date(r.createdAt.getTime() + LFG_VISIBLE_MS),
		id: String(r._id),
		leader: leaders.get(r.steamId) as ChatAuthor,
		players: r.players,
		tags: [...(r.tags ?? [])].sort((a, b) => a.localeCompare(b)),
		title: r.title,
		voice: !!r.voice,
	}));
	return { items, nextCursor: page.nextCursor, ...total };
}

export interface CreatePartyInput {
	description: string;
	players: number;
	tags: string[];
	title: string;
	voice: boolean;
}

/**
 * Create a party and announce it on the activity feed (legacy inserted a
 * `post` with type = 1 and message "title////description////players////id").
 */
export async function createParty(
	actor: ChatActor,
	input: CreatePartyInput
): Promise<{ id: string }> {
	const tags = [...new Set(input.tags.filter((t) => TAG_SET.has(t)))];
	const players = Math.min(
		LFG_PLAYERS_MAX,
		Math.max(LFG_PLAYERS_MIN, Math.trunc(input.players))
	);
	const leaderId = new ObjectId(actor.userId);
	return await withTransaction(async (session) => {
		const [party] = await LfgPartyModel.create(
			[
				{
					description: input.description,
					leaderId,
					players,
					steamId: actor.steamId,
					tags,
					title: input.title,
					voice: input.voice,
				},
			],
			{ session }
		);
		if (!party) {
			throw new Error("Party insert failed");
		}
		await ActivityModel.create(
			[
				{
					actorId: leaderId,
					payload: {
						description: input.description,
						players,
						tags,
						title: input.title,
						voice: input.voice,
					},
					refId: String(party._id),
					refType: "LfgParty",
					type: "lfg.party",
				},
			],
			{ session }
		);
		return { id: String(party._id) };
	});
}
