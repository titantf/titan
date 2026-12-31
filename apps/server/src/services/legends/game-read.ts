// What the game plugin needs of Defeat the 7 Legends (GET /api/game/v1/legends):
// the legends awake now with their community fight, the news and heals, the
// target of the running turn, and all seven for the Legend Eggs, which hatch a
// legend at any time, awake or beaten, and never touch a pool (#1974). A beaten
// legend does not come back by itself (#1975).
import {
	LEGEND_PHASE_INFO,
	legendModifierOf,
	legendPhaseOf,
	legendStatusAt,
} from "@hype/contracts/legends-hunt";
import { LegendNewsModel } from "@hype/db";
import type { LegendsGameResponse } from "@hype/game-contract";

import { pendingLegendDeltas } from "./fold";
import { gameTarget } from "./game-target";
import { gameEscortOf, gameLegendHeals } from "./heal";
import { type BossDoc, bossesOf, healthOf, numeralOf } from "./read";
import { huntAt } from "./roster";

/** News the plugin gets: the last 30 minutes, at most 20 lines. */
const GAME_NEWS_MS = 30 * 60_000;
const GAME_NEWS_MAX = 20;
const BEATEN_KEY_RE = /:beaten$/u;

/** What a game server needs to build a legend's robot, whatever its fight. */
const robotOf = (boss: BossDoc) => ({
	className: boss.className,
	cosmetics: boss.cosmetics,
	id: String(boss._id),
	maxHealth: boss.maxHealth,
	name: boss.name,
	numeral: numeralOf(boss.slot),
	power: boss.power,
	robotHealth: boss.robotHealth,
	slot: boss.slot,
	team: boss.team,
	weapons: boss.weapons,
});

/** The legends awake now, for the game plugin. */
export async function gameLegends(
	now: Date = new Date()
): Promise<LegendsGameResponse> {
	const out: LegendsGameResponse = {
		legends: [],
		news: [],
		now: Math.floor(now.getTime() / 1000),
		// Plays may name their legend (#1791), with or without a hunt.
		playById: true,
	};
	const hunt = await huntAt(now);
	if (!hunt) {
		return out;
	}
	const bosses = await bossesOf(hunt._id);
	const awake = bosses.filter(
		(b) => legendStatusAt(b, hunt.endsAt, now) === "awake"
	);
	const [pending, news, heals] = await Promise.all([
		pendingLegendDeltas(awake.map((b) => b._id)),
		LegendNewsModel.find(
			{
				at: { $gte: new Date(now.getTime() - GAME_NEWS_MS) },
				// Every server hears of a fallen legend already (./news.ts).
				key: { $not: BEATEN_KEY_RE },
			},
			{ at: 1, key: 1, text: 1 }
		)
			.sort({ at: 1 })
			.limit(GAME_NEWS_MAX)
			.lean<{ at: Date; key: string; text: string }[]>(),
		gameLegendHeals(now),
	]);
	out.heals = heals;
	out.news = news.map((n) => ({
		at: Math.floor(n.at.getTime() / 1000),
		id: n.key,
		text: n.text,
	}));
	out.target = gameTarget(bosses, hunt.endsAt, now);
	out.roster = bosses.map((boss) => ({
		...robotOf(boss),
		escort: null,
		health: boss.maxHealth,
		modifier: null,
		phase: "armour",
		phaseLabel: LEGEND_PHASE_INFO.armour.label,
	}));
	out.legends = awake.map((boss) => ({
		...robotOf(boss),
		escort: gameEscortOf(boss),
		health: healthOf(boss, pending.get(String(boss._id)) ?? 0),
		modifier: legendModifierOf(boss.modifier),
		phase: legendPhaseOf(boss.phase),
		phaseLabel: LEGEND_PHASE_INFO[legendPhaseOf(boss.phase)].label,
	}));
	return out;
}
