// Challenge packs the server keeps in place: the Smissmas pack goes live with
// the Christmas season and pays a year of Titan Plus once every challenge in
// it is done (the set bonus: game/challenges-contracts); the Slender Fortress
// (#361), Ghost Town MvM (#363) and Halloween spell (#364, spell-packs.ts)
// packs stay for good. The `challenges-ensure-season-pack` job creates
// each one once; after that staff own it (edits in the Challenge Factory stay).
import { CHRISTMAS_2026 } from "@hype/contracts/flair-catalog";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	LawModuleModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import type { LawFilter } from "@hype/game-contract";

import { ROAD_TO_A_ROBOTIC_WIZARD, ROAD_TO_A_WIZARD } from "./spell-packs";

// The season challenge check (scripts/game/season-challenges.test.ts) reads
// every pack this module exports.
export { ROAD_TO_A_ROBOTIC_WIZARD, ROAD_TO_A_WIZARD } from "./spell-packs";

export interface SeasonChallenge {
	description: string;
	/** Where and how it counts (a game mode, a one-round streak). Unset: anywhere. */
	filter?: LawFilter;
	/** Titan Law module code (law_modules.code). */
	module: string;
	name: string;
	/** The goal, in the module's unit. */
	points: number;
}

/** A set bonus item, by its store item legacy id. */
export interface SeasonReward {
	itemLegacyId: number;
	quantity: number;
}

export interface SeasonPack {
	/**
	 * The category's banner art (a site path or https URL): set when the
	 * category is made, and on an existing one while its banner is empty,
	 * so a campaign never shows without art (#1329). Staff edits stay.
	 */
	banner?: string;
	/** Category by name; made (enabled) when missing. */
	category: string;
	challenges: SeasonChallenge[];
	description: string;
	/** Made disabled when false; staff turn it on in the admin list. Default true. */
	enabled?: boolean;
	/** null: never ends. */
	expiresAt: Date | null;
	key: string;
	name: string;
	plusMonths: number;
	/** Set bonus items, on top of `plusMonths`. */
	rewards?: SeasonReward[];
	/**
	 * Turns a set that was made off on, once: only while nobody has edited it
	 * since this time (its `updatedAt`), so a staff switch-off later stays.
	 */
	switchOnIfUntouchedSince?: Date;
	unlockAt: Date;
}

/**
 * Smissmas 2026: five challenges for the whole season, on any Titan server
 * and against any enemy (most servers run MvM). All five pay a year of
 * Titan Plus.
 */
export const SMISSMAS_2026: SeasonPack = {
	category: "Winter Brawl",
	challenges: [
		{
			description: "Get 1,500 kills on Titan servers.",
			module: "kill",
			name: "Naughty List",
			points: 1500,
		},
		{
			description: "Heal 25,000 health for your team.",
			module: "heal",
			name: "Warm Hearts",
			points: 25_000,
		},
		{
			description: "Play 20 hours on Titan servers.",
			module: "play_time",
			name: "Home for the Holidays",
			points: 1200,
		},
		{
			description: "Win 50 rounds.",
			module: "win_round",
			name: "Gift Wrapped",
			points: 50,
		},
		{
			description: "Get 300 assists.",
			module: "assist",
			name: "Santa's Little Helper",
			points: 300,
		},
	],
	description:
		"Finish all five goals before the Smissmas season ends to get 1 year of Titan+.",
	expiresAt: new Date(CHRISTMAS_2026.until),
	key: "smissmas-2026",
	name: "Smissmas 2026",
	plusMonths: 12,
	unlockAt: new Date(CHRISTMAS_2026.from),
};

/** Store items of the set bonus (legacy ids). */
const XP_ITEM = 2302;
const GEMS_ITEM = 2303;
const CHEST_ITEM = 2518;

/** Slender Fortress (sm_servertype of the slender_ maps). */
const SLENDER_MODE: LawFilter = {
	gamemodes: { any: ["*slender fortress"] },
	v: 1,
};

/**
 * Slender Fortress (#361): pages and escapes count through titan-law's SF2
 * hooks (`sf_finditem`, `sf_escape`), which only fire in that mode; play time
 * counts on Slender Fortress only. It never ends. On for players: the live
 * set, made off on 21 Dec, is switched on once by the pack job.
 */
export const SLENDER_FORTRESS: SeasonPack = {
	category: "Slender Fortress",
	challenges: [
		{
			description: "Collect 50 pages in Slender Fortress.",
			module: "sf_finditem",
			name: "Page Turner",
			points: 50,
		},
		{
			description: "Collect 5 pages in one round of Slender Fortress, 3 times.",
			filter: { streak: { kind: "oneround", max: 4 }, v: 1 },
			module: "sf_finditem",
			name: "Five in the Dark",
			points: 3,
		},
		{
			description: "Escape 10 times in Slender Fortress.",
			module: "sf_escape",
			name: "Way Out",
			points: 10,
		},
		{
			description: "Play 3 hours of Slender Fortress.",
			filter: SLENDER_MODE,
			module: "play_time",
			name: "Graveyard Shift",
			points: 180,
		},
	],
	description:
		"Survive the Slender Fortress mode: find pages, escape and keep playing. Finish all four for 20,000 XP, 1,000 Gems and a Chest.",
	expiresAt: null,
	key: "slender-fortress",
	name: "Lights Out",
	plusMonths: 0,
	rewards: [
		{ itemLegacyId: XP_ITEM, quantity: 20_000 },
		{ itemLegacyId: GEMS_ITEM, quantity: 1000 },
		{ itemLegacyId: CHEST_ITEM, quantity: 1 },
	],
	switchOnIfUntouchedSince: new Date("2026-12-21T16:30:00Z"),
	unlockAt: new Date("2026-12-21T00:00:00Z"),
};

/**
 * Ghost Town (mvm_ghost_town, "Caliginous Caper", and its 666 mission): the
 * map rule matches the map name, so every mission on it counts.
 */
const GHOST_TOWN_MAP: LawFilter = {
	maps: {
		any: [
			{ caseSensitive: false, match: "contains", pattern: "mvm_ghost_town" },
		],
	},
	v: 1,
};

/**
 * Ghost Town MvM (#363): souls (`collect_soul`, TF2's Halloween soul packs),
 * robots killed, bombs reset and waves won, all on the Ghost Town map only.
 * It never ends. On for players: the live set, made off on 21 Dec, is
 * switched on once by the pack job. titan-seasonal keeps Ghost Town's soul
 * packs outside Halloween too, so the souls count all year.
 */
export const GHOST_TOWN: SeasonPack = {
	// Ghost Town's own TF2 map picture, as the servers page shows it (#1329).
	banner: "/servers/stock/mvm_ghost_town.webp",
	category: "Mann vs. Machine",
	challenges: [
		{
			description: "Collect 200 souls in Ghost Town.",
			filter: GHOST_TOWN_MAP,
			module: "collect_soul",
			name: "Soul Harvest",
			points: 200,
		},
		{
			description: "Eliminate 500 robots in Ghost Town.",
			filter: {
				...GHOST_TOWN_MAP,
				target: { kind: "robot", sameTeam: false, self: false },
			},
			module: "kill",
			name: "Exorcist",
			points: 500,
		},
		{
			description: "Reset the bomb 10 times in Ghost Town.",
			filter: GHOST_TOWN_MAP,
			module: "reset_bomb",
			name: "Graveyard Guard",
			points: 10,
		},
		{
			description: "Win 15 waves in Ghost Town.",
			filter: GHOST_TOWN_MAP,
			module: "win_wave",
			name: "Rest in Pieces",
			points: 15,
		},
	],
	description:
		"Hold the haunted town against the robot horde: collect souls, eliminate robots, reset the bomb and win waves in Ghost Town. Finish all four for 20,000 XP, 1,000 Gems and a Chest.",
	expiresAt: null,
	key: "mvm-ghost-town",
	name: "Ghost Town",
	plusMonths: 0,
	rewards: [
		{ itemLegacyId: XP_ITEM, quantity: 20_000 },
		{ itemLegacyId: GEMS_ITEM, quantity: 1000 },
		{ itemLegacyId: CHEST_ITEM, quantity: 1 },
	],
	switchOnIfUntouchedSince: new Date("2026-12-22T00:00:00Z"),
	unlockAt: new Date("2026-12-21T00:00:00Z"),
};

/** Every pack the job keeps in place. */
export const SEASON_PACKS: readonly SeasonPack[] = [
	SMISSMAS_2026,
	SLENDER_FORTRESS,
	GHOST_TOWN,
	ROAD_TO_A_WIZARD,
	ROAD_TO_A_ROBOTIC_WIZARD,
];

export type EnsurePackResult =
	| { created: true; key: string; setId: string }
	| {
			created: false;
			key: string;
			reason:
				| "exists"
				| "switched-on"
				| "ended"
				| "missing-modules"
				| "missing-items";
			missing?: string[];
	  };

/** Gives the pack's category its banner while the category has none. */
export async function fillCategoryBanner(
	pack: Pick<SeasonPack, "banner" | "category">
) {
	if (!pack.banner) {
		return;
	}
	await ChallengeCategoryModel.updateOne(
		{ banner: { $in: ["", null] }, name: pack.category },
		{ $set: { banner: pack.banner } }
	);
}

export async function categoryId(name: string, banner = "") {
	const found = await ChallengeCategoryModel.findOne(
		{ name },
		{ _id: 1 }
	).lean();
	if (found) {
		return found._id;
	}
	const [made] = await ChallengeCategoryModel.create([
		{ banner, enabled: true, name },
	]);
	if (!made) {
		throw new Error(`could not make the challenge category ${name}`);
	}
	return made._id;
}

/** Store item ids of the set bonus, or the legacy ids that are missing. */
export async function rewardItems(
	rewards: SeasonReward[]
): Promise<
	| { items: { itemId?: mongoose.Types.ObjectId; quantity: number }[] }
	| { missing: string[] }
> {
	if (rewards.length === 0) {
		return { items: [] };
	}
	const found = await StoreItemModel.find(
		{ legacyId: { $in: rewards.map((r) => r.itemLegacyId) } },
		{ _id: 1, legacyId: 1 }
	).lean();
	const ids = new Map(found.map((i) => [Number(i.legacyId), i._id]));
	const missing = rewards
		.filter((r) => !ids.has(r.itemLegacyId))
		.map((r) => String(r.itemLegacyId));
	if (missing.length > 0) {
		return { missing };
	}
	return {
		items: rewards.map((r) => ({
			itemId: ids.get(r.itemLegacyId),
			quantity: r.quantity,
		})),
	};
}

/**
 * Make the pack when it is missing and its season has not ended. The set
 * and its challenges go in one transaction, so a player never sees half a
 * pack; the unique `seasonKey` makes a second run a no-op.
 */
export async function ensureSeasonPack(
	pack: SeasonPack = SMISSMAS_2026,
	now = new Date()
): Promise<EnsurePackResult> {
	await fillCategoryBanner(pack);
	if (await ChallengeSetModel.exists({ seasonKey: pack.key })) {
		if (pack.switchOnIfUntouchedSince) {
			const on = await ChallengeSetModel.updateOne(
				{
					enabled: false,
					seasonKey: pack.key,
					updatedAt: { $lte: pack.switchOnIfUntouchedSince },
				},
				{ $set: { enabled: true } }
			);
			if (on.modifiedCount > 0) {
				return { created: false, key: pack.key, reason: "switched-on" };
			}
		}
		return { created: false, key: pack.key, reason: "exists" };
	}
	if (pack.expiresAt && now.getTime() >= pack.expiresAt.getTime()) {
		return { created: false, key: pack.key, reason: "ended" };
	}
	const codes = [...new Set(pack.challenges.map((c) => c.module))];
	const modules = await LawModuleModel.find(
		{ code: { $in: codes } },
		{ code: 1 }
	).lean();
	const moduleIds = new Map(modules.map((m) => [m.code, m._id]));
	const missing = codes.filter((code) => !moduleIds.has(code));
	if (missing.length > 0) {
		return {
			created: false,
			key: pack.key,
			missing,
			reason: "missing-modules",
		};
	}
	const rewardIds = await rewardItems(pack.rewards ?? []);
	if ("missing" in rewardIds) {
		return {
			created: false,
			key: pack.key,
			missing: rewardIds.missing,
			reason: "missing-items",
		};
	}
	const category = await categoryId(pack.category, pack.banner);
	const unlockAt =
		pack.unlockAt.getTime() > now.getTime() ? pack.unlockAt : now;
	try {
		const setId = await withTransaction(async (session) => {
			const [set] = await ChallengeSetModel.create(
				[
					{
						authorId: null,
						categoryId: category,
						description: pack.description,
						enabled: pack.enabled ?? true,
						expiresAt: pack.expiresAt,
						name: pack.name,
						plusMonths: pack.plusMonths,
						publishedAt: now,
						rewardRequirement: 0,
						seasonKey: pack.key,
						unlockAt,
					},
				],
				{ session }
			);
			if (!set) {
				throw new Error("insert failed");
			}
			await ChallengeModel.insertMany(
				pack.challenges.map((c) => ({
					authorId: null,
					description: c.description,
					...(c.filter ? { filter: c.filter } : {}),
					lawModuleId: moduleIds.get(c.module),
					name: c.name,
					points: c.points,
					publishedAt: now,
					setId: set._id,
					unlockAt,
				})),
				{ session }
			);
			if (rewardIds.items.length > 0) {
				await ChallengeSetRewardModel.insertMany(
					rewardIds.items.map((r) => ({ ...r, setId: set._id })),
					{ session }
				);
			}
			return String(set._id);
		});
		return { created: true, key: pack.key, setId };
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return { created: false, key: pack.key, reason: "exists" };
		}
		throw error;
	}
}
