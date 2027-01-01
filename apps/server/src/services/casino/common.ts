// Shared helpers for the casino services: sequences, user summaries, item
// details, activity + Discord announcements. Taking items into a round and
// handing them out is in ./round-holds.ts.

import { randomUUID } from "node:crypto";
import { colouredName, plainText } from "@hype/contracts/colour-codes";
import type { ItemCopyView } from "@hype/contracts/item-copy";
import { tagColourCode } from "@hype/contracts/name-tags";
import { titleColourCode } from "@hype/contracts/player-titles";
import { publicEffectFunction } from "@hype/contracts/public-item-function";
import { utcDay } from "@hype/contracts/utc-day";
import {
	ActivityModel,
	BankItemModel,
	CasinoCounterModel,
	GameServerModel,
	GiveawayModel,
	type Lottery,
	LotteryModel,
	RconCommandModel,
	SafeModel,
	StoreItemModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import {
	type CursorPage,
	cursorFilter,
	cursorPage,
} from "@hype/db/lib/pagination";
import {
	formatUtcDateTime,
	nextUtcWeekday,
	WEEKDAY,
} from "@hype/db/lib/utc-week";
import { ENV } from "../../env.server";
import { absoluteSiteUrl } from "../../lib/site";
import { loadProfileCards } from "../core/user-cards";
import { postInBackground } from "../discord-feeds/post";
import { itemImageUrl } from "../inventory/catalog";
import { heldCopies, withCopy } from "../inventory/item-copies";
import { count } from "../social/post-words";
import type { ObjectId, Session } from "./types";

type Id = ObjectId | string;

/* ------------------------------- sequences -------------------------------- */

/** Atomically increments and returns a counter (round numbers, bts_tried). */
export async function nextSequence(
	key: string,
	session?: Session,
	by = 1
): Promise<number> {
	const doc = await CasinoCounterModel.findOneAndUpdate(
		{ key },
		{ $inc: { value: by } },
		{ returnDocument: "after", session, upsert: true }
	).lean();
	return doc?.value ?? by;
}

/** Round-number sequences and the collection whose unique `number` they feed. */
export type RoundSequence = "seq:giveaway" | "seq:lottery" | "seq:safe";

function highestRoundNumber(
	key: RoundSequence,
	session?: Session
): Promise<{ number: number } | null> {
	const opts = { session, sort: { number: -1 as const } };
	switch (key) {
		case "seq:giveaway":
			return GiveawayModel.findOne(
				{},
				{ number: 1 },
				{ ...opts, ...WITH_GUILD_ONLY }
			).lean();
		case "seq:lottery":
			return LotteryModel.findOne({}, { number: 1 }, opts).lean();
		default:
			return SafeModel.findOne({}, { number: 1 }, opts).lean();
	}
}

/**
 * Next public round number for a lottery / safe / giveaway. Self-healing:
 * after a legacy import the counter may lag behind the imported numbers, so
 * the highest existing `number` (read in the same session) is used as a floor
 * and the counter is moved past it. Without this every new round would hit
 * the unique `number` index (and roll the counter back with the transaction).
 */
export async function nextRoundNumber(
	key: RoundSequence,
	session?: Session
): Promise<number> {
	const seq = await nextSequence(key, session);
	const top = await highestRoundNumber(key, session);
	const max = top?.number ?? 0;
	if (seq > max) {
		return seq;
	}
	await CasinoCounterModel.updateOne(
		{ key },
		{ $set: { value: max + 1 } },
		{ session }
	);
	return max + 1;
}

/* ------------------------------- pagination ------------------------------- */

/** Cursor query for round lists sorted by `{ number: -1, _id: -1 }`. */
export const numberCursorFilter = (cursor?: string) =>
	cursorFilter(cursor, "number", -1);

/** Sort spec for `numberCursorFilter` (tuple form keeps the key order). */
export const NUMBER_DESC: [string, -1][] = [
	["number", -1],
	["_id", -1],
];

/** Trim `limit + 1` docs (sorted by number desc) and map the page. */
export async function numberCursorPage<
	D extends { _id: ObjectId; number: number },
	T,
>(
	docs: D[],
	limit: number,
	map: (page: D[]) => Promise<T[]> | T[]
): Promise<CursorPage<T>> {
	const { items, nextCursor } = cursorPage(docs, limit, (d) => ({
		id: d._id,
		v: d.number,
	}));
	return { items: await map(items), nextCursor };
}

/* ---------------------------- user summaries ------------------------------ */

export interface UserSummary {
	avatar: string;
	id: string;
	name: string;
	nameColor: string;
	steamId: string;
}

/** Display info (from Profile) for a set of user ids. */
export async function userSummaries(
	ids: readonly (Id | null | undefined)[],
	session?: Session
): Promise<Map<string, UserSummary>> {
	const cards = await loadProfileCards(ids, { session });
	return new Map(
		[...cards].map(([id, p]) => [
			id,
			{
				avatar: p.avatar,
				id,
				name: p.name,
				nameColor: p.nameColor,
				steamId: p.steamId,
			},
		])
	);
}

export const summaryOf = (
	map: Map<string, UserSummary>,
	id: Id | null | undefined
): UserSummary | null => (id ? (map.get(String(id)) ?? null) : null);

/* --------------------------------- items ---------------------------------- */

/**
 * Legacy item names/descriptions embed #RRGGBB colour codes and '' escapes:
 * `plainText`, the one parser (@hype/contracts/colour-codes).
 */
export const cleanItemText = (text: string | null | undefined): string =>
	plainText(text).trim();

/** What a text item shows of itself: its coloured name, its own text and colour. */
export const ownLook = (
	def: {
		function?: string | null;
		name?: string | null;
		type?: string | null;
	} = {}
) => ({
	colouredName: colouredName({ ...def, name: def.name ?? "" }),
	effect:
		publicEffectFunction(def) ?? titleColourCode(def) ?? tagColourCode(def),
});

/** An item in a pot or a picker, with what the copy shows of itself (#1621). */
export interface ItemView extends ItemCopyView {
	colouredName?: string;
	description: string;
	/** A text item's own text and colour, as on `MarketItem`. */
	effect: string | null;
	/** The held copy in a pot; the inventory row in a picker (./stake-list.ts). */
	id: string;
	image: string;
	/** The item itself, for its preview card. */
	itemId?: string;
	name: string;
	/** Cents. */
	price: number;
	quality: string;
	type: string;
}

/** Rows (held copies or inventory rows) with catalog details, price desc then name (legacy order). */
export async function itemViewsOf(
	rows: readonly { _id: Id; itemId: Id }[],
	session?: Session
): Promise<ItemView[]> {
	if (rows.length === 0) {
		return [];
	}
	const defs = await StoreItemModel.find(
		{ _id: { $in: rows.map((row) => row.itemId) } },
		{
			description: 1,
			function: 1,
			image: 1,
			name: 1,
			price: 1,
			quality: 1,
			type: 1,
		},
		{ session }
	).lean();
	const byId = new Map(defs.map((d) => [String(d._id), d]));
	const views: ItemView[] = [];
	for (const row of rows) {
		const def = byId.get(String(row.itemId));
		views.push({
			...ownLook(def),
			description: cleanItemText(def?.description),
			id: String(row._id),
			image: itemImageUrl(def?.image),
			itemId: String(row.itemId),
			name: cleanItemText(def?.name) || "Unknown item",
			price: def?.price ?? 0,
			quality: def?.quality ?? "Common",
			type: def?.type ?? "",
		});
	}
	return views.sort(
		(a, b) => b.price - a.price || a.name.localeCompare(b.name)
	);
}

/** Held copies (the rows a round stores) with catalog details, price desc then name. */
export async function heldItemViews(
	heldIds: readonly Id[],
	session?: Session
): Promise<ItemView[]> {
	if (heldIds.length === 0) {
		return [];
	}
	const held = await BankItemModel.find(
		{ _id: { $in: heldIds } },
		{ itemId: 1 },
		{ session }
	).lean();
	return itemViewsOf(held, session);
}

/**
 * Held items grouped by their holder (lottery / giveaway), priced with the
 * snapshot taken when they were pooled, each group sorted price desc. Each
 * comes as its copy shows itself to anybody: these lists are public.
 */
export async function groupedItemViews(
	rows: readonly { bankItemId: ObjectId; group: ObjectId; price: number }[]
): Promise<Map<string, ItemView[]>> {
	const ids = rows.map((r) => r.bankItemId);
	const [views, copies] = await Promise.all([
		heldItemViews(ids),
		heldCopies(ids, null),
	]);
	const byBank = new Map(views.map((v) => [v.id, v]));
	const out = new Map<string, ItemView[]>();
	for (const r of rows) {
		const v = byBank.get(String(r.bankItemId));
		if (!v) {
			continue;
		}
		const list = out.get(String(r.group)) ?? [];
		list.push(withCopy({ ...v, price: r.price }, copies.get(v.id)));
		out.set(String(r.group), list);
	}
	for (const list of out.values()) {
		list.sort((a, b) => b.price - a.price || a.name.localeCompare(b.name));
	}
	return out;
}

/* ---------------------------------- time ---------------------------------- */

/**
 * Next Sunday 00:00 UTC after the UTC day of `from`, at least a day away
 * (lottery draw and lucky coin reset). See `nextUtcWeekday`.
 */
export function nextSunday(from: Date = new Date()): Date {
	return nextUtcWeekday(from, WEEKDAY.sunday);
}

export function ordinal(n: number): string {
	const mod100 = n % 100;
	if (mod100 >= 11 && mod100 <= 13) {
		return `${n}th`;
	}
	const suffix = ["th", "st", "nd", "rd"][n % 10] ?? "th";
	return `${n}${n % 10 > 3 ? "th" : suffix}`;
}

export const dollars = (cents: number, digits = 0): string =>
	(cents / 100).toLocaleString("en-US", {
		maximumFractionDigits: digits,
		minimumFractionDigits: digits,
	});

/* ------------------------- activity / announcements ----------------------- */

/** Legacy `post` type ids → Activity.type. */
export const ACTIVITY_TYPES = {
	giveawayCreated: "casino.giveaway.created", // 11
	lotteryContribution: "casino.lottery.contribution", // 15
	lotteryDrawn: "casino.lottery.drawn", // 8
	lotteryReport: "casino.lottery.report", // 7
	safeExploded: "casino.safe.exploded", // 5
	safeReport: "casino.safe.report", // 6
	safeSpawned: "casino.safe.spawned", // 3
	safeUnlocked: "casino.safe.unlocked", // 4
} as const;

export function recordActivity(
	input: {
		actorId?: Id | null;
		payload?: Record<string, unknown>;
		refId?: Id;
		refType?: string;
		type: (typeof ACTIVITY_TYPES)[keyof typeof ACTIVITY_TYPES];
	},
	session?: Session
) {
	return ActivityModel.create(
		[
			{
				actorId: input.actorId ?? undefined,
				payload: input.payload,
				refId: input.refId ? String(input.refId) : undefined,
				refType: input.refType,
				type: input.type,
			},
		],
		{ session }
	);
}

/**
 * The feed line of a daily report, once per UTC day of `at`: a run that was cut
 * off or comes late starts over. Its job's lock keeps two runs apart. Returns
 * the key of the day for `announce`, so Discord gets it once as well.
 */
export async function recordDailyReport(
	at: Date,
	input: Parameters<typeof recordActivity>[0]
): Promise<string> {
	const day = utcDay(at);
	const told = await ActivityModel.exists({
		createdAt: { $gte: new Date(`${day}T00:00:00.000Z`) },
		"payload.day": day,
		type: input.type,
	});
	if (!told) {
		await recordActivity({ ...input, payload: { ...input.payload, day } });
	}
	return `${input.type}:${day}`;
}

/** The text of the daily Lottery Report in Discord. */
export const lotteryReportText = (
	lottery: Pick<Lottery, "drawAt" | "number" | "pot" | "ticketCount">
): string =>
	`Lottery #${lottery.number.toLocaleString("en-US")} currently has $${dollars(lottery.pot)} with a total of ${count(lottery.ticketCount, "ticket")}. Earn lucky coins by playing on the servers and spend them on lottery tickets before it draws on ${formatUtcDateTime(lottery.drawAt)}.`;

export interface DiscordEmbed {
	color: number;
	description: string;
	title: string;
	url?: string;
}

export const siteUrl = (path: string) => absoluteSiteUrl(path);

/**
 * Fire-and-forget Discord embed in the "casino" feed: the titan.tf bot, else
 * `CASINO_DISCORD_WEBHOOK_URL` (discord-feeds/webhooks.ts); never throws. Call
 * AFTER the transaction committed so retries do not double-post. Every call is
 * one new thing that happened, unless it has a `key`: that is posted once.
 */
export function announce(
	embed: DiscordEmbed,
	key: string = randomUUID()
): void {
	if (ENV.NODE_ENV === "test") {
		return;
	}
	postInBackground("casino", key, {
		allowed_mentions: { parse: [] },
		embeds: [embed],
	});
}

const RCON_UNSAFE_RE = /[;"\\{}\r\n]/gu;
/** `//` starts a comment in the game console and would end the line there. */
const SLASHES_RE = /\/{2,}/gu;

/** Strip characters that could break out of (or inject colour tags into) an RCON command. */
export const rconStrip = (text: string) =>
	text.replace(RCON_UNSAFE_RE, "").replace(SLASHES_RE, "/");
export const rconSafe = (text: string) => rconStrip(text).trim();

/**
 * Queue in-game announcements on every enabled game server (legacy try_key.php
 * inserted sm_ga_chat / sm_ga_center rows into `rcon` per heartbeat node). Runs
 * inside the caller's transaction so a rolled-back win announces nothing.
 * `chat` may contain colour tags (callers pass user text through `rconSafe`).
 * Without `center` only the chat line is sent. `command` is one more server
 * command to run with it, such as a sound. `notOn` is a server to leave
 * out, one that said it in its own chat already.
 */
export async function queueInGameBroadcast(
	message: {
		center?: string;
		chat: string;
		command?: string;
		notOn?: ObjectId | null;
	},
	session?: Session
): Promise<number> {
	const { notOn } = message;
	const servers = await GameServerModel.find(
		{ ...(notOn ? { _id: { $ne: notOn } } : {}), enabled: { $ne: false } },
		{ _id: 1 },
		{ session }
	).lean();
	if (servers.length === 0) {
		return 0;
	}
	const now = new Date();
	const docs = servers.flatMap((server) => [
		{
			command: `sm_ga_chat ${message.chat}`,
			createdAt: now,
			issuerJob: "website_job",
			serverId: server._id,
		},
		...(message.center
			? [
					{
						command: `sm_ga_center ${rconSafe(message.center)}`,
						createdAt: now,
						issuerJob: "website_job",
						serverId: server._id,
					},
				]
			: []),
		...(message.command
			? [
					{
						command: message.command,
						createdAt: now,
						issuerJob: "website_job",
						serverId: server._id,
					},
				]
			: []),
	]);
	await RconCommandModel.insertMany(docs, { session });
	return docs.length;
}
