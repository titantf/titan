// Medals as items (#769): THE one place that hands out medal items. Every
// medal of the collection is a store item of type "Medal" with a `medalKey`
// (the medal id), made the first time anyone earns it. A player who earned
// a medal gets one copy of it, once: MedalGrant has one row per player and
// medal (a unique index), written in the same transaction as the copy, so a
// second or racing grant changes nothing. A medal is never taken back.
//
// When: the medals are earned in a dozen places (game levels, season ends,
// collector levels, donations, GitHub commits, the advent calendar, Secret
// Santa, challenges, contracts...), so the job change stream watches the rows
// they come from (jobs/stream/medal-routes.ts) and the XP code reports a level
// that reaches a medal; both sync the player at once (./sync-soon.ts, #226).
// The daily catch-up (./catch-up.ts) and the player's own inventory read
// (`refreshMedalItems`, at most every few minutes per player) cover the rest,
// and scripts/backfill-medal-items.ts syncs every player once. A copy arrives
// marked new, like any other (item-gateway.ts).
//
// News (./announce.ts): a medal earned from now on sends one notification and
// one feed entry, in the same transaction. Medals a player had earned before
// send none: those of a backfill, and those of the first sync of a player,
// which hands out everything they hold already. So after a new medal is added
// that many players hold already, run the backfill: it gives it quietly.
// The rules are the collection's (@hype/contracts/medal-items).
import {
	earnedMedalIds,
	MEDAL_ITEM_TYPE,
	type MedalEarnSources,
	type MedalItemDef,
	medalItemDef,
	medalItemDescription,
	medalItemFunction,
	medalItemImage,
} from "@hype/contracts/medal-items";
import { yearsBetween } from "@hype/contracts/medal-progress";
import type { SeasonBadgeKind } from "@hype/contracts/progression";
import {
	InventoryItemModel,
	MedalGrantModel,
	mongoose,
	ProfileModel,
	SeasonBadgeModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { heldLegacyBadges } from "../flair/legacy";
import { createCopies } from "../inventory/item-gateway";
import { invalidateItemCaches } from "../inventory/staff-items/audit";
import { playerSeasons } from "../progression/seasons/standing";
import { playerLevelsFor } from "../social/player-levels";
import { clearCache } from "../stats/cache";
import { announceMedals } from "./announce";
import { grantedMedalIds } from "./granted";
import { medalProgress } from "./progress";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

const oid = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/* ------------------------------- definitions ------------------------------ */

/** The store item of a medal, made when there is none. `created`: made now. */
export async function ensureMedalDefinition(
	medal: MedalItemDef
): Promise<{ _id: ObjectId; created: boolean }> {
	const find = () =>
		StoreItemModel.findOne(
			// `$type` as in the partial unique index, so the query can use it.
			{ medalKey: { $eq: medal.id, $type: "string" } },
			{ _id: 1 }
		).lean<{ _id: ObjectId }>();
	const existing = await find();
	if (existing) {
		return { _id: existing._id, created: false };
	}
	try {
		const doc = await StoreItemModel.create({
			description: medalItemDescription(medal),
			function: medalItemFunction(medal.id),
			image: medalItemImage(medal.id),
			isGiftable: false,
			isMarketable: false,
			isTradable: false,
			medalKey: medal.id,
			name: medal.name,
			price: 0,
			quality: medal.quality,
			type: MEDAL_ITEM_TYPE,
		});
		invalidateItemCaches();
		return { _id: doc._id, created: true };
	} catch (error) {
		const raced = isDuplicateKeyError(error) ? await find() : null;
		if (!raced) {
			throw error;
		}
		return { _id: raced._id, created: false };
	}
}

/* --------------------------------- earned --------------------------------- */

/**
 * What the collection would read for `userId`, read on the server as the
 * owner sees it, and their Steam id. Null when the account has no profile.
 */
export async function medalSourcesOf(
	userId: Id,
	now: Date = new Date()
): Promise<{ sources: MedalEarnSources; steamId: string } | null> {
	const id = oid(userId);
	const [profile, user] = await Promise.all([
		ProfileModel.findOne({ userId: id }, { steamId: 1 }).lean<{
			steamId?: string | null;
		}>(),
		UserModel.findById(id, { createdAt: 1 }).lean<{
			createdAt?: Date | null;
		}>(),
	]);
	const steamId = profile?.steamId;
	if (!steamId) {
		return null;
	}
	const owner = { id: String(id), name: "", role: null };
	// As it is now: a medal earned a second ago must not wait for the cache.
	clearCache(`seasons:player:${steamId}`);
	const [levels, seasons, kinds, legacy, progress] = await Promise.all([
		playerLevelsFor(steamId, owner, now).then((r) => r.body),
		playerSeasons(steamId),
		// Every kind ever given: the profile read keeps the newest badges only.
		SeasonBadgeModel.distinct("kind", { steamId }).exec() as Promise<
			SeasonBadgeKind[]
		>,
		heldLegacyBadges(steamId),
		medalProgress({
			createdAt: user?.createdAt ? new Date(user.createdAt) : null,
			steamId,
			userId: String(id),
		}),
	]);
	const sources: MedalEarnSources = {
		flair: { owned: legacy.map((badge) => badge.id) },
		levels,
		progress,
		seasons: {
			...seasons,
			badges: [...seasons.badges, ...kinds.map((kind) => ({ kind }))],
		},
		years: progress.memberSince
			? yearsBetween(new Date(progress.memberSince), now)
			: null,
	};
	return { sources, steamId };
}

/* --------------------------------- grants --------------------------------- */

export interface MedalSyncResult {
	/** Store items made now (the first player to earn a medal). */
	created: number;
	/** Medals earned by the rules. */
	earned: number;
	/** Copies handed out now. */
	granted: number;
	/** Earned medals the player already had. */
	held: number;
	/** False when the account has no profile (nothing to do). */
	player: boolean;
}

export interface MedalSyncOptions {
	/** Count only: make no definitions and grant nothing (the backfill's dry run). */
	dryRun?: boolean;
	now?: Date;
	/** What gave it, kept on the grant. A backfill tells nobody. */
	source?: "backfill" | "sync";
}

interface Pending {
	itemId: ObjectId;
	medal: string;
}

/** Whom the medals go to, and how. */
interface Grantee {
	/** Tell the player and the activity feed. */
	announce: boolean;
	source: "backfill" | "sync";
	steamId: string;
	userId: ObjectId;
}

/** Grant rows, copies and news for `pending`, all in one transaction. */
function grantAll(
	{ announce, source, steamId, userId }: Grantee,
	pending: readonly Pending[]
): Promise<number> {
	return withTransaction(async (session) => {
		const at = new Date();
		const grants = pending.map((p) => ({
			_id: new mongoose.Types.ObjectId(),
			grantedAt: at,
			medal: p.medal,
			serial: null,
			source,
			userId,
		}));
		// The grants first: the unique index stops a racing second grant
		// here, before it makes a copy.
		await MedalGrantModel.insertMany(grants, { session });
		const copies = await createCopies(
			pending.map((p) => ({
				itemId: p.itemId,
				owner: { steamId, userId },
				quantity: 1,
			})),
			{ activity: "medal", feed: false, origin: "reward" },
			session
		);
		const ids = copies.flat();
		const rows = await InventoryItemModel.find(
			{ _id: { $in: ids } },
			{ itemId: 1, serial: 1 },
			{ session }
		).lean<{ itemId: ObjectId; serial?: number | null }[]>();
		const serialOf = new Map(
			rows.map((row) => [String(row.itemId), row.serial ?? null])
		);
		await MedalGrantModel.bulkWrite(
			grants.map((g, i) => ({
				updateOne: {
					filter: { _id: g._id },
					update: {
						$set: {
							serial: serialOf.get(String(pending[i]?.itemId)) ?? null,
						},
					},
				},
			})),
			{ session }
		);
		if (announce) {
			await announceMedals(
				userId,
				pending.map((p) => ({
					...p,
					serial: serialOf.get(String(p.itemId)) ?? null,
				})),
				session
			);
		}
		return grants.length;
	});
}

/** One by one, after a racing sync won some of them: the rest still go. */
async function grantEach(
	to: Grantee,
	pending: readonly Pending[]
): Promise<number> {
	let granted = 0;
	for (const p of pending) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per medal, so one clash skips only that medal
			granted += await grantAll(to, [p]);
		} catch (error) {
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		}
	}
	return granted;
}

/**
 * Give `userId` a copy of every medal they earned and do not hold yet.
 * Idempotent: a second run (or a racing one) grants nothing more.
 */
export async function syncMedalItems(
	userId: Id,
	options: MedalSyncOptions = {}
): Promise<MedalSyncResult> {
	const id = oid(userId);
	const source = options.source ?? "sync";
	const read = await medalSourcesOf(id, options.now);
	const empty = { created: 0, earned: 0, granted: 0, held: 0 };
	if (!read) {
		return { ...empty, player: false };
	}
	const { steamId } = read;
	const earned = earnedMedalIds(read.sources);
	const have = await grantedMedalIds(id);
	const missing = earned.flatMap((medalId) => {
		const def = medalItemDef(medalId);
		return def && !have.has(medalId) ? [def] : [];
	});
	const result = {
		...empty,
		earned: earned.length,
		held: earned.length - missing.length,
		player: true,
	};
	if (missing.length === 0 || options.dryRun) {
		return result;
	}
	const pending: Pending[] = [];
	for (const def of missing) {
		// biome-ignore lint/performance/noAwaitInLoops: definitions are made once each, in collection order
		const item = await ensureMedalDefinition(def);
		result.created += item.created ? 1 : 0;
		pending.push({ itemId: item._id, medal: def.id });
	}
	const to: Grantee = {
		announce: source !== "backfill" && have.size > 0,
		source,
		steamId,
		userId: id,
	};
	try {
		result.granted = await grantAll(to, pending);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		result.granted = await grantEach(to, pending);
	}
	result.held += pending.length - result.granted;
	return result;
}

/* ------------------------------ the read hook ----------------------------- */

/** A player's medals are synced at most this often (per server process). */
export const MEDAL_SYNC_EVERY_MS = 10 * 60_000;
/** How long the inventory read waits for a sync before it answers anyway. */
export const MEDAL_SYNC_WAIT_MS = 1500;

const lastSync = new Map<string, number>();
const running = new Map<string, Promise<unknown>>();

/** Forget when players were synced (tests). */
export function resetMedalSyncClock(): void {
	lastSync.clear();
}

/**
 * Sync `userId`'s medal items unless that was done in the last few minutes,
 * waiting at most MEDAL_SYNC_WAIT_MS: a slow sync goes on in the background
 * and its medals show on the next read. Never throws (a failed sync is
 * logged and tried again on a later read).
 */
export async function refreshMedalItems(
	userId: Id,
	{ now = Date.now(), waitMs = MEDAL_SYNC_WAIT_MS } = {}
): Promise<void> {
	const key = String(userId);
	const last = lastSync.get(key);
	if (
		running.has(key) ||
		(last !== undefined && now - last < MEDAL_SYNC_EVERY_MS)
	) {
		return;
	}
	lastSync.set(key, now);
	if (lastSync.size > 50_000) {
		lastSync.clear();
		lastSync.set(key, now);
	}
	const run = syncMedalItems(key)
		.catch((error: unknown) => {
			lastSync.delete(key);
			console.error("[medals] item sync failed", key, error);
		})
		.finally(() => running.delete(key));
	running.set(key, run);
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		run,
		new Promise<void>((resolve) => {
			timer = setTimeout(resolve, waitMs);
		}),
	]);
	clearTimeout(timer);
}
