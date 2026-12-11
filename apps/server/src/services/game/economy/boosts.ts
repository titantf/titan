// XP/gem boosts (legacy `Client_AddXP` multipliers, `titan/progression/function.sp:806-900`,
// gem drop bonuses `titan/currency/gem.sp`, daily raid `titan/dailyraid.sp`).
//
// The plugin never multiplies (§1.7): it sends BASE amounts. This module
// computes the server-wide boost state (raid, event, sponsor, player count) and
// the per-award multiplier registered with the reward kernel
// (`registerXpBoostProvider`). Legacy boosts are ADDITIVE: total = base × (1 +
// Σ bonuses).
import {
	EventBoostModel,
	EventModel,
	GamePresenceModel,
	ProfileModel,
	ServerLiveModel,
	StartupOrderModel,
} from "@hype/db";
import type { BoostsSection } from "@hype/game-contract";
import {
	BoostsSectionSchema,
	catalogue,
	ECONOMY_XP_BASE,
} from "@hype/game-contract";

import { LEVEL_CURVE } from "../../core/level";
import { currentRaid } from "../../events/reports";
import type { XpBoostInput } from "../core/rewards";
import type { GameServerCtx, ObjectId } from "../core/types";
import type { LocalTime } from "./clock";
import { hasNameTag, isTwilight, isWeekend, localTime } from "./clock";

/** Additive XP bonuses (×100), legacy values. */
export const XP_BONUS_PCT = {
	dailyRaid: 200,
	event: 200,
	friday: 200,
	fridayNameTag: 200,
	lowPlayers: 50,
	sponsor: 500,
	twilight: 400,
} as const;

/** Supercharge tiers by session time (legacy `GetClientTime`), highest first. */
export const SUPERCHARGE_TIERS = [
	{ bonusPct: 800, seconds: 21_600 },
	{ bonusPct: 600, seconds: 14_400 },
	{ bonusPct: 400, seconds: 10_800 },
	{ bonusPct: 200, seconds: 7200 },
	{ bonusPct: 150, seconds: 3600 },
	{ bonusPct: 125, seconds: 1800 },
] as const;

/** XP rewards granted without boosts (legacy `bIgnoreBoost = true`). */
export const UNBOOSTED_REASONS = new Set(["loot:xpVial", "loot:faucet"]);

/** Time-reward rates (legacy timers: gems 180 s, lucky coin 60 s, "Time Played" 85 XP / 300 s). */
export const TIME_RATES = {
	gemSeconds: 180,
	luckySeconds: 60,
	timeXpBase: 85,
	timeXpSeconds: 300,
} as const;

export interface ServerBoostState {
	at: number;
	/** Name of the event with a gem boost in force ("" = none). */
	gemsEvent: string;
	/** Open sessions on the server (legacy `GetPlayerCount()`, humans). */
	humans: number;
	isMvM: boolean;
	raid: { active: boolean; gamemode: string };
	sponsor: { steamId: string; userId: string } | null;
	/** Name of the event with an XP boost in force ("" = none). */
	xpEvent: string;
}

const CACHE_MS = 10_000;
const cache = new Map<string, ServerBoostState>();

/** Tests: forget cached server state. */
export function clearBoostCache(): void {
	cache.clear();
}

const REGION_PREFIX_RE = /^\s*(?:\[[^\]]*\]|\([^)]*\)|[A-Z]{2,4}\s*[|-])\s*/u;
const XP_BOOST_RE = /\b(?:xp|exp|experience)\b/iu;
const GEM_BOOST_RE = /\bgems?\b/iu;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** Legacy `T_DailyRaid`: the raid gamemode appears as a word in the hostname (region prefix stripped). */
export function raidMatches(gamemode: string, hostname: string): boolean {
	if (!gamemode) {
		return false;
	}
	const host = hostname.replace(REGION_PREFIX_RE, "");
	return (
		host === gamemode ||
		new RegExp(`\\b${escapeRe(gamemode)}\\b`, "iu").test(host)
	);
}

async function activeEventBoosts(server: GameServerCtx, now: Date) {
	const events = await EventModel.find({
		deleted: false,
		endAt: { $gte: now },
		pending: false,
		startAt: { $lte: now },
	})
		.select("_id parentId serverIp title")
		.limit(50)
		.lean();
	const relevant = events.filter(
		(e) => !e.serverIp || e.serverIp === server.address
	);
	if (relevant.length === 0) {
		return { gems: "", xp: "" };
	}
	const ids = relevant.flatMap((e) =>
		e.parentId ? [e._id, e.parentId] : [e._id]
	);
	const boosts = await EventBoostModel.find({ eventId: { $in: ids } })
		.select("eventId text")
		.lean();
	const titleOf = (eventId: ObjectId) =>
		relevant.find(
			(e) =>
				String(e._id) === String(eventId) ||
				String(e.parentId) === String(eventId)
		)?.title ?? "";
	let xp = "";
	let gems = "";
	for (const b of boosts) {
		if (!xp && XP_BOOST_RE.test(b.text)) {
			xp = titleOf(b.eventId as ObjectId);
		}
		if (!gems && GEM_BOOST_RE.test(b.text)) {
			gems = titleOf(b.eventId as ObjectId);
		}
	}
	return { gems, xp };
}

async function loadServerState(
	server: GameServerCtx,
	now: Date
): Promise<ServerBoostState> {
	// Sequential on purpose: inside an event transaction every Mongoose call joins
	// the (single) transaction session, which must not run operations in parallel.
	const ping = await ServerLiveModel.findOne({ serverId: server._id })
		.select("hostname map")
		.lean();
	const humans = await GamePresenceModel.countDocuments({
		endedAt: null,
		serverId: server._id,
	});
	const raid = await currentRaid();
	const events = await activeEventBoosts(server, now);
	const sponsor = await StartupOrderModel.findOne({
		ip: server.address,
		status: "active",
	})
		.select("steamId userId")
		.lean();
	const hostname = ping?.hostname || server.name;
	const map = ping?.map ?? "";
	const gamemode = raid?.gamemode ?? "";
	return {
		at: now.getTime(),
		gemsEvent: events.gems,
		humans,
		isMvM: map.startsWith("mvm_") || server.tags.includes("mvm"),
		raid: { active: raidMatches(gamemode, hostname), gamemode },
		sponsor: sponsor
			? { steamId: sponsor.steamId ?? "", userId: String(sponsor.userId) }
			: null,
		xpEvent: events.xp,
	};
}

/** Server-wide boost state (cached 10 s per server). */
export async function serverBoostState(
	server: GameServerCtx,
	now = new Date()
): Promise<ServerBoostState> {
	const key = String(server._id);
	const hit = cache.get(key);
	if (hit && Math.abs(now.getTime() - hit.at) < CACHE_MS) {
		return hit;
	}
	const state = await loadServerState(server, now);
	cache.set(key, state);
	return state;
}

export const lowPlayers = (s: ServerBoostState) =>
	s.isMvM ? s.humans < 3 : s.humans < 5;

export function superchargePct(seconds: number): number {
	return SUPERCHARGE_TIERS.find((t) => seconds >= t.seconds)?.bonusPct ?? 0;
}

/** Additive XP bonus (×100) for one award. */
export function xpBonusPct(input: {
	local: LocalTime;
	name: string;
	sessionSeconds: number;
	state: ServerBoostState;
	userId: string;
}): number {
	const { local, state } = input;
	let pct = 0;
	if (state.sponsor && state.sponsor.userId === input.userId) {
		pct += XP_BONUS_PCT.sponsor;
	}
	if (state.xpEvent) {
		pct += XP_BONUS_PCT.event;
	}
	if (state.raid.active) {
		pct += XP_BONUS_PCT.dailyRaid;
	}
	if (isTwilight(local)) {
		pct += XP_BONUS_PCT.twilight;
	}
	if (local.weekday === "Friday") {
		pct += XP_BONUS_PCT.friday;
		if (hasNameTag(input.name)) {
			pct += XP_BONUS_PCT.fridayNameTag;
		}
	}
	if (lowPlayers(state)) {
		pct += XP_BONUS_PCT.lowPlayers;
	}
	return pct + superchargePct(input.sessionSeconds);
}

/**
 * Seconds the REWARD RECIPIENT has been connected (legacy GetClientTime of
 * each winner): the event's own session when the recipient is the actor,
 * else the recipient's open session on the calling server (server-scoped
 * team missions and boss rewards have no session of their own).
 */
async function sessionSeconds(input: XpBoostInput): Promise<number> {
	const { ctx } = input;
	const isActor =
		ctx.sessionId !== null &&
		ctx.userId !== null &&
		String(ctx.userId) === String(input.userId);
	const presence = isActor
		? await GamePresenceModel.findOne(
				{ installId: ctx.install.installId, sessionId: ctx.sessionId },
				{ startedAt: 1 },
				{ session: ctx.session }
			).lean()
		: await GamePresenceModel.findOne(
				{
					endedAt: null,
					serverId: ctx.server._id,
					startedAt: { $lte: ctx.occurredAt },
					userId: input.userId,
				},
				{ startedAt: 1 },
				{ session: ctx.session }
			)
				.sort({ startedAt: -1 })
				.lean();
	if (!presence) {
		return 0;
	}
	return Math.max(
		0,
		Math.floor((ctx.occurredAt.getTime() - presence.startedAt.getTime()) / 1000)
	);
}

/** The kernel boost provider: multiplier = 1 + Σ bonuses (legacy additive boosts). */
export async function economyXpBoost(input: XpBoostInput): Promise<number> {
	// Server boosts (Friday, low players, supercharge, events) belong to a
	// server; a reward claimed on the website pays the base XP.
	if (UNBOOSTED_REASONS.has(input.reason) || input.ctx.origin === "site") {
		return 1;
	}
	const { ctx } = input;
	const userId = String(input.userId);
	const state = await serverBoostState(ctx.server, ctx.occurredAt);
	const seconds = await sessionSeconds(input);
	const profile =
		ctx.profile && String(ctx.profile.userId) === userId
			? ctx.profile
			: await ProfileModel.findOne(
					{ userId: input.userId },
					{ name: 1 },
					{ session: ctx.session }
				).lean();
	const pct = xpBonusPct({
		local: localTime(ctx.occurredAt, ctx.server.region),
		name: profile?.name ?? "",
		sessionSeconds: seconds,
		state,
		userId,
	});
	return 1 + pct / 100;
}

/* ----------------------------- gem drop bonuses ----------------------------- */

export interface GemDropContext {
	local: LocalTime;
	name: string;
	plus: boolean;
	state: ServerBoostState;
}

/** Gems of one drop without the ads bonus (legacy `Client_DropGems`). */
export function gemsPerDrop(c: GemDropContext): number {
	let gems = 1;
	if (c.state.gemsEvent) {
		gems += 1;
	}
	if (c.state.raid.active) {
		gems += 1;
	}
	if (isTwilight(c.local)) {
		gems += 3;
	}
	if (hasNameTag(c.name) && isWeekend(c.local)) {
		gems += 1;
	}
	if (c.plus) {
		gems += 1;
	}
	return gems;
}

/** Lucky coins per coin event (legacy `Client_AddLuckyCoin`: +1 on Mondays). */
export const luckyPerCoin = (local: LocalTime) =>
	local.weekday === "Monday" ? 2 : 1;

/* ------------------------------ boosts section ------------------------------ */

export async function buildBoostsSection(
	server: GameServerCtx,
	now = new Date()
): Promise<BoostsSection> {
	const state = await serverBoostState(server, now);
	const local = localTime(now, server.region);
	const flag = (active: boolean, bonusPct: number, name: string) => ({
		active,
		bonusPct,
		name,
	});
	const xpReasons = [...catalogue.xpReasons.values()]
		.map((r) => ({
			baseMilliXp:
				r.reason in ECONOMY_XP_BASE
					? Math.ceil(
							ECONOMY_XP_BASE[r.reason as keyof typeof ECONOMY_XP_BASE] * 1000
						)
					: 0,
			reason: r.reason,
		}))
		.sort((a, b) => a.reason.localeCompare(b.reason));
	return BoostsSectionSchema.parse({
		gems: {
			ads: 1,
			dailyRaid: state.raid.active,
			event: state.gemsEvent,
			plus: 1,
			twilight: isTwilight(local),
			weekendNameTag: isWeekend(local),
		},
		levelCurve: LEVEL_CURVE,
		luckyMonday: local.weekday === "Monday",
		raid: state.raid,
		rates: TIME_RATES,
		sponsorSteamId: state.sponsor?.steamId ?? "",
		supercharge: [...SUPERCHARGE_TIERS].reverse(),
		time: {
			hour: local.hour,
			timeZone: local.timeZone,
			weekday: local.weekday,
		},
		xp: {
			dailyRaid: flag(state.raid.active, XP_BONUS_PCT.dailyRaid, "Daily Raids"),
			event: flag(
				Boolean(state.xpEvent),
				XP_BONUS_PCT.event,
				state.xpEvent ? `Event: ${state.xpEvent}` : "Event"
			),
			friday: flag(
				local.weekday === "Friday",
				XP_BONUS_PCT.friday,
				"Double XP Friday"
			),
			fridayNameTag: flag(
				local.weekday === "Friday",
				XP_BONUS_PCT.fridayNameTag,
				"Friday Multiplier"
			),
			lowPlayers: flag(
				lowPlayers(state),
				XP_BONUS_PCT.lowPlayers,
				state.isMvM ? "< 3 Players" : "< 5 Players"
			),
			sponsor: flag(
				Boolean(state.sponsor),
				XP_BONUS_PCT.sponsor,
				"Server Sponsor"
			),
			twilight: flag(
				isTwilight(local),
				XP_BONUS_PCT.twilight,
				"Twilight Hours"
			),
		},
		xpReasons,
	});
}
