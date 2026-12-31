// XP/gem boosts (legacy `Client_AddXP` multipliers, `titan/progression/function.sp:806-900`,
// gem drop bonuses `titan/currency/gem.sp`, daily raid `titan/dailyraid.sp`).
//
// The plugin never multiplies (§1.7): it sends BASE amounts. This module
// computes the server-wide boost state (raid, event, sponsor, Party Pack,
// server boost, player count, MvM fill) and the per-award multiplier registered
// with the reward kernel (`registerXpBoostProvider`). Legacy boosts are ADDITIVE:
// total = base × (1 + Σ bonuses).
import { COMMUNITY_BONUS_LIMITS } from "@hype/contracts/community-bonus";
import {
	SERVER_BOOST_LEVELS,
	type ServerBoostLevel,
	type ServerBoostMode,
	serverBoostLevel,
	serverBoostMode,
	serverBoostXpPct,
} from "@hype/contracts/server-boosts-rules";
import { playsMvm } from "@hype/contracts/servers-limits";
import {
	GamePresenceModel,
	PartyPackModel,
	ProfileModel,
	ServerLiveModel,
} from "@hype/db";
import {
	type BoostsSection,
	BoostsSectionSchema,
	BREAKTHROUGHS,
	catalogue,
	ECONOMY_XP_BASE,
} from "@hype/game-contract";

import { LEVEL_CURVE } from "../../core/level";
import { currentRaid } from "../../events/reports";
import {
	type ServerBoostNow,
	serverBoostNow,
} from "../../servers/boosts/active";
import { serverBoostSection } from "../../servers/boosts/game";
import { findServerSponsor } from "../../servers/sponsored/lookup";
import { activeWelcomeBoost } from "../../welcome-boost/active";
import type { XpBoostInput } from "../core/rewards";
import type { GameServerCtx, ObjectId } from "../core/types";
import { BUDDY_BOND_PCT, buddyBondPct } from "../store/buddy-active";
import {
	hasNameTag,
	isTwilight,
	isWeekend,
	type LocalTime,
	localTime,
	regionClock,
} from "./clock";
import { activeEventBoosts } from "./event-boosts";
import {
	loadMvmFill,
	type MvmFill,
	mvmFillPct,
	mvmFull,
	mvmSlots,
} from "./mvm-boost";
import { sessionSeconds } from "./session-seconds";

/** Additive XP bonuses (×100), legacy values. */
export const XP_BONUS_PCT = {
	/** Near the teammate of a Buddy Bond (#935); more bonds never add up. */
	buddyBond: BUDDY_BOND_PCT,
	dailyRaid: 200,
	event: COMMUNITY_BONUS_LIMITS.xp.max,
	friday: 200,
	fridayNameTag: 200,
	lowPlayers: 50,
	/** A Party Pack used on the server (#1065), for everyone there; small for the hourly xpOut budget. */
	partyPack: 20,
	/** Titan+ members boosted the server (#429), for everyone there: Level 1; a higher level gives more (#6311). */
	serverBoost: SERVER_BOOST_LEVELS[0].xpPct,
	sponsor: 500,
	twilight: 400,
} as const;

/** Supercharge tiers by play time without a longer break (#319), highest first. */
export const SUPERCHARGE_TIERS = [
	{ bonusPct: 800, seconds: 21_600 },
	{ bonusPct: 600, seconds: 14_400 },
	{ bonusPct: 400, seconds: 10_800 },
	{ bonusPct: 200, seconds: 7200 },
	{ bonusPct: 150, seconds: 3600 },
	{ bonusPct: 125, seconds: 1800 },
] as const;

/**
 * XP rewards granted without boosts (legacy `bIgnoreBoost = true`), the
 * Auto seed extra, which is a share of the base XP by itself (#1691),
 * breakthroughs, which pay the XP they name (#150), and the goals and set
 * bonuses of campaigns ("challenge"), where boosts made one goal pay hundreds
 * of levels (#5085).
 */
export const UNBOOSTED_REASONS = new Set([
	"autoSeed",
	"breakthrough",
	"challenge",
	"loot:xpVial",
	"loot:faucet",
]);

/** Time-reward rates (legacy timers: gems 180 s, lucky coin 60 s, "Time Played" 85 XP / 300 s). */
export const TIME_RATES = {
	gemSeconds: 180,
	luckySeconds: 60,
	timeXpBase: 85,
	timeXpSeconds: 300,
} as const;

export interface ServerBoostState {
	at: number;
	/** Level of the server's boosts (#6311), also after their extra XP; absent = 0. */
	boostLevel?: ServerBoostLevel;
	/** What the server plays, where that changes a perk of its level. */
	boostMode?: ServerBoostMode;
	/** Name of the event with a gem boost in force ("" = none). */
	gemsEvent: string;
	/** Its extra gems a drop; absent = 1. */
	gemsEventExtra?: number;
	/** Open sessions on the server (legacy `GetPlayerCount()`, humans). */
	humans: number;
	isMvM: boolean;
	/** MvM fill (#140): humans defending and the visible slots; null/absent off MvM (then `humans` counts). */
	mvm?: MvmFill | null;
	/** Party Pack live on the server (#1065); null or absent = none. */
	partyPack?: { expiresAt: number; name: string; steamId: string } | null;
	raid: { active: boolean; gamemode: string };
	/** Extra XP of a boosted server (#429), by its level; null or absent = none. */
	serverBoost?: { endsAt: number; pct: number } | null;
	sponsor: { steamId: string; userId: string } | null;
	/** Name of the event with an XP boost in force ("" = none). */
	xpEvent: string;
	/** Its bonus (×100); absent = `XP_BONUS_PCT.event`, which is also the most. */
	xpEventPct?: number;
}

const CACHE_MS = 10_000;
const cache = new Map<string, ServerBoostState>();

/** Tests: forget cached server state. */
export function clearBoostCache(): void {
	cache.clear();
}

/** Forget one server's cached state (a Party Pack just started there). */
export function forgetServerBoosts(serverId: ObjectId | string): void {
	cache.delete(String(serverId));
}

const REGION_PREFIX_RE = /^\s*(\[[^\]]*\]|\([^)]*\)|[A-Z]{2,4}\s*[|-])\s*/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Legacy `T_DailyRaid`: the raid gamemode appears as a word in the hostname (region prefix stripped). */
export function raidMatches(gamemode: string, hostname: string): boolean {
	if (!gamemode) {
		return false;
	}
	const host = hostname.replace(REGION_PREFIX_RE, "");
	return (
		host === gamemode ||
		new RegExp(`\\b${escapeRe(gamemode)}\\b`, "i").test(host)
	);
}

/** The part of the state that comes from the boosts on the server. */
function boostStateOf(
	{ boosts, xpEndsAt }: ServerBoostNow,
	mode: ServerBoostMode
): Pick<ServerBoostState, "boostLevel" | "boostMode" | "serverBoost"> {
	const level = serverBoostLevel(boosts.length);
	return {
		boostLevel: level,
		boostMode: mode,
		serverBoost: xpEndsAt
			? { endsAt: xpEndsAt, pct: serverBoostXpPct(level, mode) }
			: null,
	};
}

/** An MvM server: on an `mvm_` map (any case) or tagged `mvm`. */
export const isMvmServer = playsMvm;

async function loadServerState(
	server: GameServerCtx,
	now: Date
): Promise<ServerBoostState> {
	// Sequential on purpose: inside an event transaction every Mongoose call joins
	// the (single) transaction session, which must not run operations in parallel.
	const ping = await ServerLiveModel.findOne({ serverId: server._id })
		.select("hostname map playerList.steamId playerList.team slots")
		.lean();
	const humans = await GamePresenceModel.countDocuments({
		endedAt: null,
		serverId: server._id,
	});
	const raid = await currentRaid(now);
	const { gems, xp } = await activeEventBoosts(server.address, now);
	// By GameServer id (sponsored_servers); the old IP match only while the
	// server has no row (services/servers/sponsored/lookup.ts).
	const sponsor = await findServerSponsor(server);
	const partyPack = await PartyPackModel.findOne({
		expiresAt: { $gt: now },
		serverId: server._id,
		startedAt: { $lte: now },
	})
		.select("expiresAt name steamId")
		.sort({ expiresAt: -1 })
		.lean();
	const boosts = await serverBoostNow(server._id, now);
	const hostname = ping?.hostname || server.name;
	const map = ping?.map ?? "";
	const gamemode = raid?.gamemode ?? "";
	const isMvM = isMvmServer(map, server.tags);
	const mvm = isMvM ? await loadMvmFill(server._id, ping) : null;
	return {
		...boostStateOf(boosts, serverBoostMode(map, server.tags)),
		at: now.getTime(),
		gemsEvent: gems.title,
		gemsEventExtra: gems.strength,
		humans,
		isMvM,
		mvm,
		partyPack: partyPack
			? {
					expiresAt: partyPack.expiresAt.getTime(),
					name: partyPack.name ?? "",
					steamId: partyPack.steamId,
				}
			: null,
		raid: { active: raidMatches(gamemode, hostname), gamemode },
		sponsor,
		xpEvent: xp.title,
		xpEventPct: xp.strength,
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

/** The XP bonus (×100) of the event in force; one event counts, never a sum. */
const xpEventPct = (s: Pick<ServerBoostState, "xpEventPct">) =>
	s.xpEventPct ?? XP_BONUS_PCT.event;

export const lowPlayers = (s: ServerBoostState) =>
	s.isMvM ? s.humans < 3 : s.humans < 5;

/** MvM boost bonus ×100 (#140): 0 off MvM, +100 up to +300 as the defender slots fill. */
export const mvmBoostPct = (s: ServerBoostState): number =>
	s.isMvM ? mvmFillPct(s.mvm ?? { defenders: s.humans, slots: 0 }) : 0;

/** `!boosts` name of the MvM boost: the fill, or "MvM Full Server". */
function mvmBoostName(s: ServerBoostState): string {
	const fill = s.mvm ?? { defenders: s.humans, slots: 0 };
	if (!s.isMvM) {
		return "MvM";
	}
	return mvmFull(fill)
		? "MvM Full Server"
		: `MvM ${fill.defenders}/${mvmSlots(fill.slots)} Players`;
}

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
		pct += xpEventPct(state);
	}
	if (state.partyPack) {
		pct += XP_BONUS_PCT.partyPack;
	}
	if (state.serverBoost) {
		pct += state.serverBoost.pct;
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
	pct += mvmBoostPct(state);
	return pct + superchargePct(input.sessionSeconds);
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
	// The player's own boost, new or returning (#1716): added like the others.
	const welcome = await activeWelcomeBoost(
		input.userId,
		ctx.occurredAt,
		ctx.session
	);
	const buddy = await buddyBondPct(ctx, input.userId);
	return 1 + (pct + buddy + (welcome?.pct ?? 0)) / 100;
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
		gems += c.state.gemsEventExtra ?? 1;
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

/** Longest boost name `!boosts` prints (titan-economy/boosts.sp, 64 bytes). */
const BOOST_NAME_MAX = 63;

/**
 * The `event` line of `!boosts`. The plugin reads eight fixed lines, so a
 * server boost (#429) and a Party Pack (#1065) are on this one, alone or
 * together with an event.
 */
export function eventFlag(
	s: Pick<
		ServerBoostState,
		"partyPack" | "serverBoost" | "xpEvent" | "xpEventPct"
	>
): { active: boolean; bonusPct: number; name: string } {
	const running = [
		{ name: "Server boost", on: s.serverBoost, pct: s.serverBoost?.pct ?? 0 },
		{ name: "Party Pack", on: s.partyPack, pct: XP_BONUS_PCT.partyPack },
		{ name: `Event: ${s.xpEvent}`, on: s.xpEvent, pct: xpEventPct(s) },
	].filter(({ on }) => on);
	const names = running.map(({ name }) => name).join(" + ");
	return {
		active: running.length > 0,
		bonusPct: running.reduce((sum, { pct }) => sum + pct, 0) || xpEventPct(s),
		name: names.slice(0, BOOST_NAME_MAX) || "Event",
	};
}

export async function buildBoostsSection(
	server: GameServerCtx,
	now = new Date()
): Promise<BoostsSection> {
	const cachedState = await serverBoostState(server, now);
	// Read again: a held call that saw a new boost sends the game here at once,
	// and this may be another API process than the one that placed it.
	const boosts = await serverBoostNow(server._id, now);
	const mode = cachedState.boostMode ?? "play";
	const state = { ...cachedState, ...boostStateOf(boosts, mode) };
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
		breakthroughs: BREAKTHROUGHS,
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
		server: await serverBoostSection(boosts, mode),
		sponsorSteamId: state.sponsor?.steamId ?? "",
		supercharge: [...SUPERCHARGE_TIERS].reverse(),
		time: regionClock(now, server.region),
		xp: {
			dailyRaid: flag(state.raid.active, XP_BONUS_PCT.dailyRaid, "Daily Raids"),
			event: eventFlag(state),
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
			mvm: flag(state.isMvM, mvmBoostPct(state), mvmBoostName(state)),
			sponsor: flag(
				Boolean(state.sponsor),
				XP_BONUS_PCT.sponsor,
				"Sponsored Server"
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
