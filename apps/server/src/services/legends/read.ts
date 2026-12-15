// Reads of Defeat the 7 Legends: the public hunt (GET /api/legends), the
// viewer's part (GET /api/legends/me), the admin view and what the game
// plugin needs (GET /api/game/v1/legends). Health counts pending deltas too,
// so a bar moves as soon as a hit is stored, before the fold runs.
import {
	LEGEND_COUNT,
	LEGEND_CREST_BANNER_ID,
	LEGEND_NUMERALS,
	LEGEND_TOP_COUNT,
	type Legend,
	type LegendClass,
	type LegendPower,
	type LegendsAdmin,
	type LegendsHunt,
	type LegendsMe,
	type LegendTeam,
	legendBannerId,
	legendStatusAt,
} from "@hype/contracts/legends-hunt";
import {
	FlairUnlockModel,
	LegendBossModel,
	LegendDamageModel,
	type mongoose,
} from "@hype/db";
import type { LegendsGameResponse } from "@hype/game-contract";

import { isFlagEnabled } from "../core/flags";
import { loadProfileCards } from "../core/user-cards";
import { pendingLegendDeltas } from "./fold";
import { type HuntDoc, latestHunt } from "./roster";

type Id = mongoose.Types.ObjectId;

interface Item {
	defindex: number | null;
	name: string;
}

export interface BossDoc {
	_id: Id;
	art: string | null;
	beatenAt: Date | null;
	className: string | null;
	cosmetics: Item[];
	damage: number;
	finalBlow: { steamId: string; userId: Id | null } | null;
	maxHealth: number;
	name: string;
	power: string;
	powerText: string;
	robotHealth: number;
	slot: number;
	steamId: string;
	team: string;
	wakesAt: Date;
	weapons: Item[];
}

export async function bossesOf(huntId: Id): Promise<BossDoc[]> {
	return await LegendBossModel.find({ hunt: huntId })
		.sort({ slot: 1 })
		.lean<BossDoc[]>();
}

/** Pool left, counting what is not folded yet (0 once beaten). */
export function healthOf(boss: BossDoc, pending: number): number {
	if (boss.beatenAt) {
		return 0;
	}
	const damage = Math.min(boss.maxHealth, Math.max(0, boss.damage + pending));
	return Math.max(0, Math.round(boss.maxHealth - damage));
}

const numeralOf = (slot: number) => LEGEND_NUMERALS[slot - 1] ?? "I";

async function topOf(bossId: Id) {
	return await LegendDamageModel.find(
		{ bossId, damage: { $gt: 0 } },
		{ _id: 0, damage: 1, steamId: 1 }
	)
		.sort({ damage: -1 })
		.limit(LEGEND_TOP_COUNT)
		.lean<{ damage: number; steamId: string }[]>();
}

/** The hunt as the update page shows it, or null without a roster. */
export async function publicHunt(
	now: Date = new Date()
): Promise<LegendsHunt | null> {
	const hunt = await latestHunt();
	if (!hunt) {
		return null;
	}
	const bosses = await bossesOf(hunt._id);
	if (bosses.length !== LEGEND_COUNT) {
		return null;
	}
	const [pending, tops] = await Promise.all([
		pendingLegendDeltas(bosses.map((b) => b._id)),
		Promise.all(bosses.map((b) => topOf(b._id))),
	]);
	const names = await loadProfileCards(
		[
			...tops.flat().map((t) => t.steamId),
			...bosses.map((b) => b.finalBlow?.steamId),
		],
		{ by: "steamId" }
	);
	const nameOf = (steamId: string) => names.get(steamId)?.name || "Player";
	const legends: Legend[] = bosses.map((boss, i) => ({
		art: boss.art,
		beatenAt: boss.beatenAt?.toISOString() ?? null,
		className: boss.className as LegendClass | null,
		finalBlow: boss.finalBlow
			? {
					name: nameOf(boss.finalBlow.steamId),
					steamId: boss.finalBlow.steamId,
				}
			: null,
		health: healthOf(boss, pending.get(String(boss._id)) ?? 0),
		maxHealth: boss.maxHealth,
		name: boss.name,
		numeral: numeralOf(boss.slot),
		power: boss.powerText,
		slot: boss.slot,
		status: legendStatusAt(boss, hunt.endsAt, now),
		team: boss.team as LegendTeam,
		top: (tops[i] ?? []).map((t, rank) => ({
			damage: Math.floor(t.damage),
			name: nameOf(t.steamId),
			rank: rank + 1,
			steamId: t.steamId,
		})),
		wakesAt: boss.wakesAt.toISOString(),
		weapons: boss.weapons.map((w) => w.name),
	}));
	return {
		allBeaten: legends.every((l) => l.status === "beaten"),
		endsAt: hunt.endsAt.toISOString(),
		legends,
		open: true,
		season: hunt.season,
	};
}

/** Rank of `damage` on a boss's board (1 = most). */
async function rankOf(bossId: Id, damage: number): Promise<number> {
	return (
		(await LegendDamageModel.countDocuments({
			bossId,
			damage: { $gt: damage },
		})) + 1
	);
}

/** The viewer's damage, final blows and banners. */
export async function viewerLegends(viewer: {
	steamId: string;
	userId: Id;
}): Promise<LegendsMe> {
	const hunt = await latestHunt();
	const bosses = hunt ? await bossesOf(hunt._id) : [];
	const [rows, owned] = await Promise.all([
		LegendDamageModel.find(
			{ bossId: { $in: bosses.map((b) => b._id) }, userId: viewer.userId },
			{ bossId: 1, damage: 1 }
		).lean<{ bossId: Id; damage: number }[]>(),
		FlairUnlockModel.find(
			{
				itemId: {
					$in: [
						...bosses.map((b) => legendBannerId(b.slot)),
						LEGEND_CREST_BANNER_ID,
					],
				},
				steamId: viewer.steamId,
			},
			{ itemId: 1 }
		).lean<{ itemId: string }[]>(),
	]);
	const damageOf = new Map(rows.map((r) => [String(r.bossId), r.damage]));
	const ownedIds = new Set(owned.map((o) => o.itemId));
	const legends = await Promise.all(
		bosses.map(async (boss) => {
			const damage = Math.floor(damageOf.get(String(boss._id)) ?? 0);
			return {
				bannerEarned: ownedIds.has(legendBannerId(boss.slot)),
				damage,
				finalBlow: boss.finalBlow?.steamId === viewer.steamId,
				rank: damage > 0 ? await rankOf(boss._id, damage) : null,
				slot: boss.slot,
			};
		})
	);
	return {
		isLegend: bosses.some((b) => b.steamId === viewer.steamId),
		legends,
		slayer: ownedIds.has(LEGEND_CREST_BANNER_ID),
	};
}

/** Everything about the roster, for the root admin page. */
export async function adminLegends(
	now: Date = new Date()
): Promise<LegendsAdmin> {
	const hunt: HuntDoc | null = await latestHunt();
	const [flagOn, bosses, view] = await Promise.all([
		isFlagEnabled("legendsHunt"),
		hunt ? bossesOf(hunt._id) : Promise.resolve([]),
		publicHunt(now),
	]);
	const cards = new Map((view?.legends ?? []).map((l) => [l.slot, l]));
	return {
		endsAt: hunt?.endsAt.toISOString() ?? null,
		flagOn,
		launchAt: hunt?.launchAt.toISOString() ?? null,
		legends: bosses.flatMap((boss) => {
			const card = cards.get(boss.slot);
			return card
				? [
						{
							...card,
							cosmetics: boss.cosmetics,
							powerKey: boss.power as LegendPower,
							robotHealth: boss.robotHealth,
							steamId: boss.steamId,
							weaponItems: boss.weapons,
						},
					]
				: [];
		}),
		season: hunt?.season ?? null,
	};
}

/** The legends awake now, for the game plugin (none while the flag is off). */
export async function gameLegends(
	now: Date = new Date()
): Promise<LegendsGameResponse> {
	const out: LegendsGameResponse = {
		legends: [],
		now: Math.floor(now.getTime() / 1000),
	};
	if (!(await isFlagEnabled("legendsHunt"))) {
		return out;
	}
	const hunt = await latestHunt();
	if (!hunt) {
		return out;
	}
	const awake = (await bossesOf(hunt._id)).filter(
		(b) => legendStatusAt(b, hunt.endsAt, now) === "awake"
	);
	const pending = await pendingLegendDeltas(awake.map((b) => b._id));
	out.legends = awake.map((boss) => ({
		className: boss.className,
		cosmetics: boss.cosmetics,
		health: healthOf(boss, pending.get(String(boss._id)) ?? 0),
		id: String(boss._id),
		maxHealth: boss.maxHealth,
		name: boss.name,
		numeral: numeralOf(boss.slot),
		power: boss.power,
		robotHealth: boss.robotHealth,
		slot: boss.slot,
		team: boss.team,
		weapons: boss.weapons,
	}));
	return out;
}
