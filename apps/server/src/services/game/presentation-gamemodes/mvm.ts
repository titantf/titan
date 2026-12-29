// Novus MvM stats ingestion (new; §13 presentation-gamemodes): `mvm.wave`
// writes one `NovusWave` row per player of a finished wave, and
// `mvm.mission.complete` one `NovusMissionCompletion` row per player, both
// under the game's `NovusSession` (code = the plugin's `sessionKey`). The
// mission is resolved from the stats catalogue (`NovusMap` by name,
// `NovusMission` by popfile suffix); unknown missions are stored without one.
// A won wave also gets its stars, a completion its rating: stars, credit grade
// and bonus XP (#1483, ./mvm-star-times.ts and ./mvm-rating.ts), and what new best
// times and first stars pay (#1980, ./mvm-record-rewards.ts, ./mvm-star-rewards.ts); ./mvm-short-missions.ts has the missions that pay little (#1993).
// Times are in milliseconds from newer plugins (#1832), and a run with cheats or
// staff commands is saved as invalid (#1831, ./mvm-invalid.ts). Each row keeps the
// versions it was played on (#1845, ./mvm-versions.ts) and the server (#1893).
// A player who was AFK for more than half of a wave or run stays in it, but it
// does not count for them (#1985).
// Money picked up after a won wave comes in `mvm.wave.cash` and is added to the
// rows of that wave (#4723).
// Exactly-once comes from the event id: rows are only written by the event's
// transaction.
import {
	NovusMapModel,
	NovusMissionCompletionModel,
	NovusMissionModel,
	NovusSessionModel,
	NovusWaveModel,
} from "@hype/db";
import {
	type mvmMissionComplete,
	mvmRewardLines,
	type mvmWave,
	type mvmWaveCash,
} from "@hype/game-contract";
import type { z } from "zod";

import { loadProfileCards } from "../../core/user-cards";
import { shareMissionDone } from "../../social/moment-events-more";
import { missionNamed } from "../../stats/mission-records";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { tellInvite } from "../players-chat/invite-tip";
import { settleLostWave, settleMissionWon } from "../win-run/missions";
import { dropWithBonus } from "./mvm-drops";
import { forNobody, judged } from "./mvm-invalid";
import { paidPlayers, payRating, rateMission } from "./mvm-rating";
import { payRecords } from "./mvm-record-rewards";
import { tellRecord } from "./mvm-record-told";
import { isTooShort } from "./mvm-short-missions";
import { waveRecords } from "./mvm-standing";
import { payStars } from "./mvm-star-rewards";
import { rateWave } from "./mvm-star-times";
import {
	awayPlayers,
	bestMission,
	bestWave,
	isExact,
	isRecord,
	missionSeconds,
	NOT_AFK,
	runShare,
	runTeamSize,
	sameMission,
	sentTeam,
	toldBest,
	waveSeconds,
} from "./mvm-times";
import { countEarlierWaves } from "./mvm-valid-again";
import { versionFields, withVersions } from "./mvm-versions";

type WavePayload = z.infer<(typeof mvmWave)["payload"]>;
type WaveCashPayload = z.infer<(typeof mvmWaveCash)["payload"]>;
type MissionPayload = z.infer<(typeof mvmMissionComplete)["payload"]>;

/** `mvm_bigrock_advanced1` on `mvm_bigrock` → `advanced1` ('' = default mission). */
export function popfileSuffix(map: string, popfile: string): string {
	if (popfile === "" || popfile === map) {
		return "";
	}
	if (popfile.startsWith(`${map}_`)) {
		return popfile.slice(map.length + 1);
	}
	return popfile;
}

async function resolveMission(
	ctx: EventCtx,
	map: string,
	popfile: string
): Promise<ObjectId | null> {
	const mapDoc = await NovusMapModel.findOne(
		{ name: map },
		{ _id: 1 },
		{ session: ctx.session }
	).lean<{ _id: ObjectId }>();
	if (!mapDoc) {
		return null;
	}
	const mission = await NovusMissionModel.findOne(
		{ mapId: mapDoc._id, popfile: popfileSuffix(map, popfile) },
		{ _id: 1 },
		{ session: ctx.session }
	).lean<{ _id: ObjectId }>();
	return mission?._id ?? null;
}

/** The game's session (created by its first wave or completion). */
async function sessionFor(ctx: EventCtx, code: string): Promise<ObjectId> {
	const existing = await NovusSessionModel.findOne(
		{ code },
		{ _id: 1 },
		{ session: ctx.session }
	).lean<{ _id: ObjectId }>();
	if (existing) {
		return existing._id;
	}
	const [created] = await NovusSessionModel.create(
		[{ code, playedAt: ctx.occurredAt }],
		{ session: ctx.session }
	);
	if (!created) {
		return ctx.retry("SESSION_UNAVAILABLE");
	}
	return created._id as ObjectId;
}

/** What the times of a run compare within; TF2's own upgrades leave no value. */
const fieldOf = (p: MissionPayload | WavePayload, teamSize: number) => ({
	extendedUpgrades: p.extendedUpgrades || undefined,
	map: p.map,
	popfile: p.popfile,
	teamSize,
	x1000: p.x1000 ?? false,
});

/** The run modifiers a row keeps: none is left out. */
const modsOf = (p: { mods?: string[] }) =>
	p.mods?.length ? p.mods : undefined;

export async function applyMvmWave(ctx: EventCtx, payload: WavePayload) {
	const sent = withVersions(payload);
	const seen = new Set<string>();
	const players = sent.players.filter((pl) => {
		if (seen.has(pl.steamId)) {
			return false;
		}
		seen.add(pl.steamId);
		return true;
	});
	const afk = awayPlayers(players);
	const away = new Set(afk.map(({ steamId }) => steamId));
	const everyone = afk.length > 0 && afk.length === players.length;
	const counts = everyone ? forNobody(judged(sent)) : judged(sent);
	const p = { ...sent, unranked: counts.unranked };
	const seconds = waveSeconds(p);
	const sessionId = await sessionFor(ctx, p.sessionKey);
	if (!counts.invalid) {
		await countEarlierWaves(ctx, sessionId);
	}
	const missionId = await resolveMission(ctx, p.map, p.popfile);
	const field = fieldOf(
		p,
		await runTeamSize(ctx, sessionId, sentTeam(p, players.length))
	);
	const best = await bestWave(ctx, field, p.wave);
	const { stars, times } = await rateWave(ctx, field, {
		...p,
		durationSec: seconds,
	});
	// A wave of a run that is marked by mistake keeps it for when the run counts.
	const records =
		p.success && (counts.validUnranked ?? counts.unranked) === ""
			? await waveRecords(
					field,
					{ at: ctx.occurredAt, seconds, team: [...seen], wave: p.wave },
					ctx.session
				)
			: null;
	const rows = players.map((pl) => ({
		...field,
		...counts,
		...versionFields(p),
		afk: away.has(pl.steamId) || undefined,
		afkSec: pl.afkSec,
		aliveSec: pl.aliveSec,
		assists: pl.assists,
		canteens: pl.canteens,
		cash: pl.cash,
		class: pl.class,
		classes: pl.classes?.length ? pl.classes : undefined,
		damage: pl.damage,
		deaths: pl.deaths,
		endTick: p.endTick,
		exact: isExact(p),
		giantDamage: pl.giantDamage,
		giantKills: pl.giantKills,
		healing: pl.healing,
		kills: pl.kills,
		missionId,
		mods: modsOf(p),
		playedAt: ctx.occurredAt,
		record: away.has(pl.steamId) ? undefined : records?.get(pl.steamId),
		score: pl.score,
		serverId: ctx.server._id,
		sessionId,
		stars: stars ?? undefined,
		startTick: p.startTick,
		steamId: pl.steamId,
		success: p.success,
		tankDamage: pl.tankDamage,
		time: seconds,
		wave: p.wave,
	}));
	await NovusWaveModel.insertMany(rows, { session: ctx.session });
	// Too many lost waves are a loss in a win run (#213), but a mission too short
	// for full rewards does not count there, either way (#2765).
	const winRuns =
		p.success ||
		p.unranked !== "" ||
		(await isTooShort(field, p.load, ctx.session))
			? []
			: await settleLostWave(ctx, {
					map: p.map,
					present: [...seen].filter((steamId) => !away.has(steamId)),
					sessionId,
				});
	ctx.audit({
		...(afk.length > 0 ? { afk } : {}),
		invalid: counts.invalid,
		map: p.map,
		sessionKey: p.sessionKey,
		stars,
		wave: p.wave,
		...(winRuns.length > 0 ? { winRuns } : {}),
	});
	return {
		...toldBest(best),
		afk,
		missionId: missionId ? String(missionId) : null,
		record: p.success && isRecord({ seconds, unranked: p.unranked }, best),
		rows: rows.length,
		sessionId: String(sessionId),
		stars,
		times: times ?? [],
	};
}

/** Money picked up after the wave was won and sent: more for the players it has a row of. */
export async function applyMvmWaveCash(ctx: EventCtx, p: WaveCashPayload) {
	const run = await NovusSessionModel.findOne(
		{ code: p.sessionKey },
		{ _id: 1 },
		{ session: ctx.session }
	).lean<{ _id: ObjectId }>();
	const cash = new Map<string, number>();
	for (const pl of p.players) {
		cash.set(pl.steamId, (cash.get(pl.steamId) ?? 0) + pl.cash);
	}
	let rows = 0;
	if (run) {
		const added = await NovusWaveModel.bulkWrite(
			[...cash].map(([steamId, amount]) => ({
				updateOne: {
					filter: {
						sessionId: run._id,
						startTick: p.startTick,
						steamId,
						success: true,
						wave: p.wave,
					},
					update: { $inc: { cash: amount } },
				},
			})),
			{ session: ctx.session }
		);
		rows = added.matchedCount;
	}
	ctx.audit({ rows, sessionKey: p.sessionKey, wave: p.wave });
	return { rows };
}

/** The players who finish this mission by the rules for the first time. */
async function newToMission(
	ctx: EventCtx,
	p: MissionPayload,
	players: readonly string[]
): Promise<string[]> {
	if (ctx.server.trust === "dev" || p.unranked) {
		return [];
	}
	const before = await NovusMissionCompletionModel.distinct("steamId", {
		// A row from before the rules counts as finished too.
		...NOT_AFK,
		$or: [{ unranked: "" }, { unranked: { $exists: false } }],
		...sameMission(p),
		steamId: { $in: players },
	}).session(ctx.session);
	const done = new Set(before.map(String));
	return players.filter((steamId) => !done.has(steamId));
}

/** Their first finish of the mission is a moment for the feed (#1739). */
async function shareFirstFinish(
	ctx: EventCtx,
	p: MissionPayload,
	steamIds: readonly string[]
): Promise<void> {
	if (steamIds.length === 0) {
		return;
	}
	const [mission, cards] = await Promise.all([
		missionNamed(p),
		loadProfileCards(steamIds, { by: "steamId", session: ctx.session }),
	]);
	for (const { userId } of cards.values()) {
		// biome-ignore lint/performance/noAwaitInLoops: a transaction runs one operation at a time
		await shareMissionDone(
			userId,
			{ ...mission, map: p.map },
			{ now: ctx.occurredAt, session: ctx.session }
		);
	}
}

export async function applyMvmMissionComplete(
	ctx: EventCtx,
	payload: MissionPayload
) {
	const sent = withVersions(payload);
	const sessionId = await sessionFor(ctx, sent.sessionKey);
	const players = [...new Set(sent.players)];
	const share = await runShare(ctx, sessionId);
	const afk = awayPlayers(
		players.map((steamId) => ({
			...share.away.get(steamId),
			classes: share.classes.get(steamId),
			steamId,
		}))
	);
	const away = new Set(afk.map(({ steamId }) => steamId));
	const present = players.filter((steamId) => !away.has(steamId));
	const everyone = afk.length > 0 && present.length === 0;
	const counts = everyone ? forNobody(judged(sent)) : judged(sent);
	const p = { ...sent, unranked: counts.unranked };
	if (!counts.invalid) {
		await countEarlierWaves(ctx, sessionId);
	}
	const field = fieldOf(
		p,
		Math.max(share.teamSize, sentTeam(p, players.length))
	);
	const seconds = missionSeconds(p);
	const best = await bestMission(ctx, field);
	const rating = await rateMission(ctx, field, p);
	// Before the rows: a player who has one for this run was paid already.
	const due = await paidPlayers(ctx, {
		p,
		players: present,
		sessionId,
		waves: share.waves,
	});
	const paid = await payRating(rating, due);
	// A mission that is too short pays a little XP and nothing else (#1993).
	const rewarded = rating.short ? [] : due;
	const records = await payRecords(
		{ at: ctx.occurredAt, field, seconds, sessionId, team: players },
		rewarded,
		ctx.session
	);
	const firstStars = await payStars(
		{ ...field, sessionId, stars: rating.stars },
		rewarded,
		ctx.session
	);
	const rewardsOf = (steamId: string) => [
		...(records.get(steamId)?.rewards ?? []),
		...(firstStars.get(steamId) ?? []),
	];
	const lucky = rating.short ? [] : [...paid.keys()];
	const { art, blueprints } = await dropWithBonus(ctx, lucky);
	const winRuns = await settleMissionWon(ctx, {
		due: rewarded,
		map: p.map,
		present: present.length,
		seconds,
		sessionId,
	});
	await tellInvite(
		ctx,
		rewarded.map(({ steamId }) => steamId)
	);
	const firstTimers = await newToMission(ctx, p, present);
	await NovusMissionCompletionModel.insertMany(
		players.map((steamId) => ({
			...field,
			...counts,
			...versionFields(p),
			...share.away.get(steamId),
			afk: away.has(steamId) || undefined,
			bonusXp:
				ctx.server.trust === "dev" ? undefined : (paid.get(steamId) ?? 0),
			completedAt: ctx.occurredAt,
			creditGrade: rating.grade ?? undefined,
			creditsAcquired: p.creditsAcquired,
			creditsDropped: p.creditsDropped,
			classes: share.classes.get(steamId),
			exact: isExact(p),
			fightTime: p.fightMs ? seconds : p.fightSec,
			mods: modsOf(p),
			passed: records.get(steamId)?.passed,
			rewards: ctx.server.trust === "dev" ? undefined : rewardsOf(steamId),
			serverId: ctx.server._id,
			sessionId,
			stars: rating.stars ?? undefined,
			starTimes: rating.times ?? undefined,
			steamId,
			time: seconds,
			waves: p.waves,
			wavesPlayed: share.waves.get(steamId) ?? 0,
		})),
		{ session: ctx.session }
	);
	await shareFirstFinish(ctx, p, firstTimers);
	const record = isRecord({ seconds, unranked: p.unranked }, best);
	if (record && best && due.length > 0) {
		await tellRecord(ctx, {
			field,
			players: present,
			seconds,
			was: best.time,
		});
	}
	const rewards = players
		.map((steamId) => ({ lines: mvmRewardLines(rewardsOf(steamId)), steamId }))
		.filter(({ lines }) => lines.length > 0);
	ctx.audit({
		...(afk.length > 0 ? { afk } : {}),
		...(art.length > 0 ? { art } : {}),
		...(blueprints.length > 0 ? { blueprints } : {}),
		creditGrade: rating.grade,
		invalid: counts.invalid,
		map: p.map,
		paid: paid.size,
		...(rewards.length > 0 ? { rewards } : {}),
		sessionKey: p.sessionKey,
		...(rating.short ? { short: true } : {}),
		stars: rating.stars,
		waves: p.waves,
		...(winRuns.length > 0 ? { winRuns } : {}),
	});
	return {
		...toldBest(best),
		afk,
		blueprints,
		bonus: [...paid].map(([steamId, xp]) => ({ steamId, xp })),
		creditGrade: rating.grade,
		record,
		rewards,
		rows: players.length,
		sessionId: String(sessionId),
		stars: rating.stars,
		times: rating.times ?? [],
	};
}
