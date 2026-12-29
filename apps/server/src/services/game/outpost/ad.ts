// The trade ads of the game servers (#1372): which open Outpost listing a
// server reads out in chat next. Every player with a listing takes turns, on
// whatever server they play or none. Titan+ traders whose wait is over go
// first; when none is due, the turn goes to another player's newest listing.
// The server keeps the waits (titan-items/outpost_ads.sp) and sends whom to skip.
import { byteLength } from "@hype/contracts/name-tags";
import { ProfileModel } from "@hype/db";
import type { OutpostAd, OutpostAdBody } from "@hype/game-contract";

import { drawName } from "../../chat/mention-draw";
import { mentionLooks } from "../../chat/mention-look";
import { isNetworkGagged } from "../../chat/network-gags";
import { isPlusActive } from "../../core/badges";
import { bannedAmong } from "../../core/bans";
import { tradeBannedAmong } from "../../core/trade-bans";
import { blockedEitherWay } from "../../social/block-checks";
import { BRIEF_STALE_MS, cached } from "../../stats/cache";
import type { ObjectId } from "../core/types";
import { listItem, openTraders, outpostViews, playersOn } from "./outpost";

/** Traders looked at for one ad: gagged and sold out ones are passed over. */
const MAX_TRIES = 8;
/** Listings of one Titan+ trader the ads take turns through, and for how long each. */
const TURN_LISTINGS = 10;
const TURN_MS = 30 * 60_000;
/** Has text of an ad, longest first: the name loadout decides which one fits. */
const WIDTHS = [60, 50, 40, 32, 24] as const;
const NARROWEST = 24;
/** The cache key of everyone who may be shown (tests clear it), and its time. */
export const ADVERTISERS_KEY = "outpost:ads:traders";
const ADVERTISERS_TTL_MS = 60_000;

interface Trader {
	plus: boolean;
	steamId: string;
	userId: ObjectId;
}

interface TraderRow {
	gameSettings?: { tradeAds?: boolean } | null;
	plusUntil?: Date | null;
	steamId: string;
	userId: ObjectId;
}

/** Whose listings may be shown at all: "Trade Ads" on, no site or trade ban. */
async function mayAdvertise(
	steamIds: readonly string[],
	now: Date
): Promise<Trader[]> {
	const rows = await ProfileModel.find(
		{ "gameSettings.tradeAds": { $ne: false }, steamId: { $in: steamIds } },
		{ plusUntil: 1, steamId: 1, userId: 1 }
	).lean<TraderRow[]>();
	const [banned, tradeBanned] = await Promise.all([
		bannedAmong(rows, now),
		tradeBannedAmong(rows, now),
	]);
	return rows
		.filter((_, i) => !(banned[i] || tradeBanned[i]))
		.map(({ plusUntil, steamId, userId }) => ({
			plus: isPlusActive(plusUntil, now),
			steamId,
			userId,
		}));
}

/**
 * Every trader whose listings may be shown, for all servers and some minutes
 * old at most (#5287): `adOf` asks again for the one it picks.
 */
const advertisers = (): Promise<Trader[]> =>
	cached(
		ADVERTISERS_KEY,
		ADVERTISERS_TTL_MS,
		async () => mayAdvertise(await openTraders(), new Date()),
		BRIEF_STALE_MS
	);

function shuffled<T>(rows: readonly T[]): T[] {
	const out = [...rows];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = Math.floor(Math.random() * (i + 1));
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}

/** The players of this server who blocked the trader, or whom the trader blocked. */
async function blockedHere(
	trader: Trader,
	present: readonly string[]
): Promise<string[]> {
	const rows = await ProfileModel.find(
		{ steamId: { $in: present } },
		{ steamId: 1, userId: 1 }
	).lean<TraderRow[]>();
	const blocked = await blockedEitherWay(
		trader.userId,
		rows.map((row) => row.userId)
	);
	return rows
		.filter((row) => blocked.has(String(row.userId)))
		.map((row) => row.steamId);
}

/**
 * The ad of one trader; null when they may not be shown any more, are gagged
 * or have nothing left to sell.
 */
async function adOf(
	steamId: string,
	{ present, room }: { present: readonly string[]; room: number },
	now: Date
): Promise<OutpostAd | null> {
	const [gagged, [trader]] = await Promise.all([
		isNetworkGagged(steamId, now),
		mayAdvertise([steamId], now),
	]);
	if (gagged || !trader) {
		return null;
	}
	const [{ views }, looks] = await Promise.all([
		outpostViews({ kind: "all", limit: TURN_LISTINGS }, [steamId]),
		mentionLooks([steamId]),
	]);
	const turn = trader.plus ? Math.floor(now.getTime() / TURN_MS) : 0;
	const view = views[turn % Math.max(views.length, 1)];
	const look = looks.get(steamId);
	if (!(view && look)) {
		return null;
	}
	const styledName = drawName(look, "full");
	const left = room - byteLength(styledName);
	const width =
		WIDTHS.find((max) => {
			const { has, wants } = listItem(view, max);
			return byteLength(has) + byteLength(wants) <= left;
		}) ?? NARROWEST;
	return {
		...listItem(view, width),
		hideFrom: await blockedHere(trader, present),
		plus: trader.plus,
		styledName,
	};
}

/** The next trade ad for this server's chat, or null when nobody is due. */
export async function nextAd(
	{ last, room, skip }: OutpostAdBody,
	serverId: ObjectId,
	now = new Date()
): Promise<OutpostAd | null> {
	const [everyone, present] = await Promise.all([
		advertisers(),
		playersOn(serverId),
	]);
	// Nobody else would read the ad of the only player on the server.
	const alone = present.length === 1 ? present[0] : null;
	const traders = everyone.filter(({ steamId }) => steamId !== alone);
	const others = traders.filter(({ steamId }) => steamId !== last);
	const waiting = new Set(skip);
	const due = (others.length > 0 ? others : traders).filter(
		({ steamId }) => !waiting.has(steamId)
	);
	const turns = [
		...shuffled(due.filter(({ plus }) => plus)),
		...shuffled(due.filter(({ plus }) => !plus)),
	].slice(0, MAX_TRIES);
	for (const { steamId } of turns) {
		// biome-ignore lint/performance/noAwaitInLoops: the first trader nearly always has an ad
		const ad = await adOf(steamId, { present, room }, now);
		if (ad) {
			return ad;
		}
	}
	return null;
}
