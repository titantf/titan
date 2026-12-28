// What the player tracks on the in-game side panel (#748): one ordered list
// per player (PlayerTracking) of open contract runs, active quests and
// challenges and the Team Contract. The game reads it as the `tracking`
// section and changes it with `tracking.set`; the website with
// /api/progression/tracking; the legacy pins (`challenges.pin`, `quests.pin`,
// the hub's pin routes) land here too. The stored `pinned` flag of the run,
// quest or challenge mirrors the list, so every old read stays right.
//
// A player without a row tracks nothing (#1419): the Team Contract, an open
// contract and the pins carried over from the old site were never picked for
// this list. Finished or dropped items fall off the list on their own.

import {
	ChallengeSetModel,
	ContractRunModel,
	type mongoose,
	PlayerQuestModel,
	PlayerTrackingModel,
	UserChallengeModel,
} from "@hype/db";
import {
	TRACK_MAX,
	type TrackedRef,
	type TrackingSection,
} from "@hype/game-contract";

import { isLive } from "../../challenges/rules";
import type { EventCtx, SectionLoadCtx } from "../core/registry";
import { notOver } from "../quests-law/quest-expiry";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession | null | undefined;

export const TRACK_LIMIT_MESSAGE = `You can track up to ${TRACK_MAX} at once. Untrack one first: untracked ones still count.`;

const NOT_OPEN_MESSAGE = "Not one of your open contracts";

/** `PlayerQuest.status` is a number, unlike runs and challenges: 0 = active. */
const QUEST_ACTIVE = 0;

/** Run statuses that can be tracked: running (or late) and ready to claim. */
const OPEN_RUNS = ["active", "complete"] as const;

const opt = (session: Session) => (session ? { session } : {});
const same = (a: TrackedRef, b: TrackedRef) =>
	a.kind === b.kind && a.id === b.id;
const OBJECT_ID = /^[0-9a-f]{24}$/i;
const isId = (id: string) => OBJECT_ID.test(id);

interface Tracking {
	autoTrack: boolean;
	items: TrackedRef[];
	/** False: no row yet (nothing tracked). */
	stored: boolean;
}

/**
 * The player's open challenges whose pack is shown now. A pack that is hidden
 * with its mission (#4456) or over takes its goals off the tracked list, as it
 * does off every other list. What the player did in it stays.
 */
async function openChallenges(userId: Id, session: Session) {
	const rows = await UserChallengeModel.find(
		{ status: "active", userId },
		{ setId: 1 },
		opt(session)
	)
		.sort({ _id: 1 })
		.lean<{ _id: Id; setId: Id }[]>();
	if (rows.length === 0) {
		return [];
	}
	const sets = await ChallengeSetModel.find(
		{ _id: { $in: [...new Set(rows.map((r) => String(r.setId)))] } },
		{ enabled: 1, expiresAt: 1, unlockAt: 1 },
		opt(session)
	).lean();
	const now = new Date();
	const live = new Set(
		sets.filter((s) => isLive(s, now)).map((s) => String(s._id))
	);
	return rows.filter((r) => live.has(String(r.setId)));
}

/** Ids of the player's open items of each kind (to drop closed ones). */
async function openIds(userId: Id, steamId: string | null, session: Session) {
	const live = { ...notOver(new Date()), status: QUEST_ACTIVE };
	const quest = steamId
		? { ...live, $or: [{ userId }, { steamId }] }
		: { ...live, userId };
	const [runs, quests, challenges] = await Promise.all([
		ContractRunModel.find(
			{ status: { $in: [...OPEN_RUNS] }, userId },
			{ _id: 1 },
			opt(session)
		)
			.sort({ acceptedAt: -1, _id: -1 })
			.lean<{ _id: Id }[]>(),
		PlayerQuestModel.find(quest, { _id: 1 }, opt(session)).lean<
			{ _id: Id }[]
		>(),
		openChallenges(userId, session),
	]);
	return { challenges, quests, runs };
}

type Open = Awaited<ReturnType<typeof openIds>>;

function isOpen(open: Open, ref: TrackedRef): boolean {
	const has = (rows: { _id: Id }[]) =>
		rows.some((r) => String(r._id) === ref.id);
	switch (ref.kind) {
		case "contract":
			return has(open.runs);
		case "quest":
			return has(open.quests);
		case "challenge":
			return has(open.challenges);
		default:
			return ref.id === "team";
	}
}

/** The player's tracked list, open items only, in order. */
export async function readTracking(
	userId: Id,
	steamId: string | null,
	session?: Session
): Promise<Tracking & { open: Open }> {
	const [row, open] = await Promise.all([
		PlayerTrackingModel.findOne(
			{ userId },
			{ autoTrack: 1, items: 1 },
			opt(session)
		).lean<{ autoTrack?: boolean; items?: TrackedRef[] }>(),
		openIds(userId, steamId, session),
	]);
	if (!row) {
		return { autoTrack: true, items: [], open, stored: false };
	}
	const items = (row.items ?? [])
		.map((i) => ({ id: i.id, kind: i.kind }))
		.filter((i) => isOpen(open, i))
		.slice(0, TRACK_MAX);
	return { autoTrack: row.autoTrack !== false, items, open, stored: true };
}

/** The `tracking` snapshot section. */
export async function loadTrackingSection(
	ctx: SectionLoadCtx
): Promise<TrackingSection> {
	if (!ctx.userId) {
		return { autoTrack: true, items: [], max: TRACK_MAX };
	}
	const t = await readTracking(ctx.userId, ctx.steamId || null);
	return { autoTrack: t.autoTrack, items: t.items, max: TRACK_MAX };
}

async function save(
	userId: Id,
	patch: { autoTrack?: boolean; items?: TrackedRef[] },
	session: Session
) {
	await PlayerTrackingModel.updateOne(
		{ userId },
		{ $set: { ...patch, updatedAt: new Date() } },
		{ ...opt(session), upsert: true }
	);
}

/** Mirror the list on the item's own `pinned` flag (old reads, game menus). */
async function mirrorPin(
	ctx: EventCtx,
	ref: TrackedRef,
	pinned: boolean
): Promise<void> {
	if (!isId(ref.id)) {
		return;
	}
	const { steamId } = ctx;
	const set = { $set: { pinned } };
	const session = { session: ctx.session };
	if (ref.kind === "contract") {
		await ContractRunModel.updateOne({ _id: ref.id }, set, session);
		if (steamId) {
			ctx.touch(steamId, "contracts");
		}
	} else if (ref.kind === "quest") {
		await PlayerQuestModel.updateOne({ _id: ref.id }, set, session);
		if (steamId) {
			ctx.touch(steamId, "quests");
		}
	} else if (ref.kind === "challenge") {
		await UserChallengeModel.updateOne({ _id: ref.id }, set, session);
		if (steamId) {
			ctx.touch(steamId, "challenges");
		}
	}
}

/**
 * Track or untrack one item. Rejects `NOT_FOUND` when it is not the player's
 * open item and `TRACK_LIMIT` when the list is full.
 */
export async function setTracked(
	ctx: EventCtx,
	ref: TrackedRef,
	tracked: boolean
): Promise<{ id: string; kind: TrackedRef["kind"]; tracked: boolean }> {
	if (!ctx.userId) {
		return ctx.reject("PROFILE_NOT_FOUND");
	}
	const userId = ctx.userId as Id;
	const t = await readTracking(userId, ctx.steamId, ctx.session);
	if (!isOpen(t.open, ref)) {
		return ctx.reject("NOT_FOUND", NOT_OPEN_MESSAGE);
	}
	const has = t.items.some((i) => same(i, ref));
	let { items } = t;
	if (tracked && !has) {
		if (items.length >= TRACK_MAX) {
			return ctx.reject("TRACK_LIMIT", TRACK_LIMIT_MESSAGE);
		}
		items = [...items, { id: ref.id, kind: ref.kind }];
	} else if (!tracked) {
		items = items.filter((i) => !same(i, ref));
	}
	if (!t.stored || items !== t.items) {
		await save(userId, { items }, ctx.session);
	}
	await mirrorPin(ctx, ref, tracked);
	if (ctx.steamId) {
		ctx.touch(ctx.steamId, "tracking");
	}
	return { id: ref.id, kind: ref.kind, tracked };
}

/** Reorder the list: `order` holds the same items in the new order. */
export async function orderTracking(
	ctx: EventCtx,
	order: TrackedRef[]
): Promise<void> {
	const userId = ctx.userId as Id;
	const t = await readTracking(userId, ctx.steamId, ctx.session);
	const items = order.filter((o) => t.items.some((i) => same(i, o)));
	const rest = t.items.filter((i) => !items.some((o) => same(i, o)));
	await save(userId, { items: [...items, ...rest] }, ctx.session);
	if (ctx.steamId) {
		ctx.touch(ctx.steamId, "tracking");
	}
}

/** Turn on or off tracking a newly taken contract. */
export async function setAutoTrack(
	ctx: EventCtx,
	autoTrack: boolean
): Promise<void> {
	const userId = ctx.userId as Id;
	const t = await readTracking(userId, ctx.steamId, ctx.session);
	await save(userId, { autoTrack, items: t.items }, ctx.session);
	if (ctx.steamId) {
		ctx.touch(ctx.steamId, "tracking");
	}
}

/**
 * A contract was just taken (game or website): track it when the player
 * keeps `autoTrack` on and there is room; otherwise it is untracked (it still
 * counts). Never refuses the take.
 */
export async function trackNewRun(ctx: EventCtx, runId: string): Promise<void> {
	if (!ctx.userId) {
		return;
	}
	const userId = ctx.userId as Id;
	const t = await readTracking(userId, ctx.steamId, ctx.session);
	const ref: TrackedRef = { id: runId, kind: "contract" };
	const has = t.items.some((i) => same(i, ref));
	const add = t.autoTrack && !has && t.items.length < TRACK_MAX;
	const items = add ? [ref, ...t.items] : t.items;
	if (!t.stored || add) {
		await save(userId, { items }, ctx.session);
	}
	await mirrorPin(ctx, ref, has || add);
	if (ctx.steamId) {
		ctx.touch(ctx.steamId, "tracking");
	}
}
