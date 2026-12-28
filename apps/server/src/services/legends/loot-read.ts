// Legend loot (#863), the reads: the boss page (what a legend dropped and to
// whom), a player's profile (what they earned from legends) and the game read
// of a beaten legend's drops (titan-legends prints them). A player who hides
// their inventory or profile shows as "A private player" on the boss page,
// and their profile list is empty to everyone else but moderators.

import { plainPlayerName } from "@hype/contracts/colour-codes";
import { PRIVATE_PLAYER_NAME } from "@hype/contracts/item-history";
import {
	type LegendBossLoot,
	type LegendPlayerLoot,
	legendLootFloor,
} from "@hype/contracts/legends-loot";
import {
	LegendBossModel,
	LegendLootModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";
import type { LegendLootGameResponse } from "@hype/game-contract";

import {
	type HistoryViewer,
	hidesItems,
	PRIVACY_FIELDS,
	type PrivacySettings,
} from "../inventory/history-players";
import { dropsText } from "./loot-grant";
import { dropView, type LootDrop } from "./loot-items";
import { legendTitle } from "./news";
import { latestHunt } from "./roster";
import { seesHidden } from "./stats-core";

type Id = mongoose.Types.ObjectId;

/** Rows per list. */
const LIST_MAX = 100;
const GAME_MAX = 200;

interface LootRowLean {
	bossId: Id;
	createdAt: Date;
	damage: number;
	drops: LootDrop[];
	moment: "defeat" | "robot";
	rank: number;
	steamId: string;
}

const ROW_FIELDS = {
	bossId: 1,
	createdAt: 1,
	damage: 1,
	drops: 1,
	moment: 1,
	rank: 1,
	steamId: 1,
} as const;

const rowView = (row: LootRowLean) => ({
	at: row.createdAt.toISOString(),
	damage: Math.floor(row.damage),
	drops: row.drops.map(dropView),
	moment: row.moment,
	rank: row.rank,
});

interface ProfileLean {
	avatar?: string;
	name?: string;
	settings?: PrivacySettings | null;
	steamId: string;
	userId?: Id;
}

/** The loot of the legend in `slot` of the latest hunt, or null without a roster. */
export async function bossLoot(slot: number): Promise<LegendBossLoot | null> {
	const hunt = await latestHunt();
	if (!hunt) {
		return null;
	}
	const boss = await LegendBossModel.findOne(
		{ hunt: hunt._id, slot },
		{ beatenAt: 1, maxHealth: 1, name: 1, slot: 1 }
	).lean<{
		_id: Id;
		beatenAt: Date | null;
		maxHealth: number;
		name: string;
		slot: number;
	}>();
	if (!boss) {
		return null;
	}
	const rows = await LegendLootModel.find({ bossId: boss._id }, ROW_FIELDS)
		.sort({ createdAt: -1, _id: -1 })
		.limit(LIST_MAX)
		.lean<LootRowLean[]>();
	const profiles = await ProfileModel.find(
		{ steamId: { $in: [...new Set(rows.map((r) => r.steamId))] } },
		{ avatar: 1, name: 1, steamId: 1, ...PRIVACY_FIELDS }
	).lean<ProfileLean[]>();
	const bySteam = new Map(profiles.map((p) => [p.steamId, p]));
	const defeatPlayers = boss.beatenAt
		? await LegendLootModel.countDocuments({
				bossId: boss._id,
				life: "defeat",
			})
		: 0;
	return {
		beaten: Boolean(boss.beatenAt),
		defeatPlayers,
		minDamage: legendLootFloor(boss.maxHealth),
		name: boss.name,
		rows: rows.map((row) => {
			const profile = bySteam.get(row.steamId);
			const hidden = hidesItems(profile?.settings);
			return {
				...rowView(row),
				player: hidden
					? { avatar: "", name: PRIVATE_PLAYER_NAME, steamId: null }
					: {
							avatar: profile?.avatar ?? "",
							name: plainPlayerName(profile?.name) || row.steamId,
							steamId: row.steamId,
						},
			};
		}),
		slot: boss.slot,
	};
}

/**
 * A player's legend loot, newest first. Hidden (empty) when they keep their
 * inventory or profile private, unless the viewer is that player or a moderator.
 */
export async function playerLoot(
	steamId: string,
	viewer: HistoryViewer | null
): Promise<LegendPlayerLoot> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ steamId: 1, userId: 1, ...PRIVACY_FIELDS }
	).lean<ProfileLean>();
	if (
		hidesItems(profile?.settings) &&
		!seesHidden(profile ?? undefined, viewer)
	) {
		return { hidden: true, rows: [], steamId };
	}
	const rows = await LegendLootModel.find({ steamId }, ROW_FIELDS)
		.sort({ createdAt: -1, _id: -1 })
		.limit(LIST_MAX)
		.lean<LootRowLean[]>();
	const bosses = await LegendBossModel.find(
		{ _id: { $in: [...new Set(rows.map((r) => String(r.bossId)))] } },
		{ name: 1, season: 1, slot: 1 }
	).lean<{ _id: Id; name: string; season: number; slot: number }[]>();
	const byId = new Map(bosses.map((b) => [String(b._id), b]));
	return {
		hidden: false,
		rows: rows.flatMap((row) => {
			const boss = byId.get(String(row.bossId));
			return boss
				? [
						{
							...rowView(row),
							legend: { name: boss.name, season: boss.season, slot: boss.slot },
						},
					]
				: [];
		}),
		steamId,
	};
}

/** The game read: who got what when the legend fell, best hitters first. */
export async function gameLegendLoot(
	legendId: string
): Promise<LegendLootGameResponse | null> {
	const boss = await LegendBossModel.findById(legendId, {
		beatenAt: 1,
		name: 1,
		slot: 1,
	}).lean<{ _id: Id; beatenAt: Date | null; name: string; slot: number }>();
	if (!boss) {
		return null;
	}
	const rows = boss.beatenAt
		? await LegendLootModel.find(
				{ bossId: boss._id, life: "defeat" },
				ROW_FIELDS
			)
				.sort({ rank: 1 })
				.limit(GAME_MAX)
				.lean<LootRowLean[]>()
		: [];
	return {
		beaten: Boolean(boss.beatenAt),
		legendId: String(boss._id),
		name: boss.name,
		players: rows.map((row) => ({
			damage: Math.floor(row.damage),
			drops: row.drops.map(dropView),
			rank: row.rank,
			steamId: row.steamId,
			text: `${legendTitle(boss)} fell. You got ${dropsText(row.drops)}.`,
		})),
	};
}
