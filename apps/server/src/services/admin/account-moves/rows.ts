// Counts of what the two accounts of a move (#246) have, per collection: what
// the player keeps, and what refuses the move because the new Steam account's
// own account already has it. Nothing is merged: a new account that holds
// anything of value is refused, never emptied and never dropped.
import type { AccountMoveCount } from "@hype/contracts/account-moves";
import { AccountModel, type mongoose, StoreItemModel } from "@hype/db";
import type { Model } from "mongoose";

import {
	accountPlans,
	type CollectionPlan,
	ownerFilter,
	type Subject,
} from "../../core/account-data/policy";
import { ownKeys } from "./own-keys";
import { profileValues } from "./parties";
import { KEPT_COLLECTIONS, SWITCHED_COLLECTIONS, steamPaths } from "./paths";

type Filter = Record<string, unknown>;
type Session = mongoose.ClientSession;

/** Counting stops here: the preview shows "10,000+". */
export const COUNT_CAP = 10_000;
/** Collections counted at the same time. */
const BATCH = 10;
/** A single count never runs longer than this. */
const COUNT_MAX_MS = 30_000;

/**
 * What a first sign-in and a look around the site leave behind, or what only
 * names the Steam account: none of it is worth anything, so it does not refuse
 * a move. The new account has to sign in once, and its profile can be opened
 * by anyone: a page that was only looked at must never count. Rows with the
 * user id stay on the locked account; rows with only the SteamID64 join the
 * player's own. Any collection that is not here refuses the move, a new one
 * included.
 */
export const HARMLESS_COLLECTIONS = new Set<string>([
	...SWITCHED_COLLECTIONS,
	// Which coins a player was told about, written on their first sign-in.
	"achievement_tiers",
	"blog_views",
	"calendar_views",
	// A round is made ready when a casino page is opened. One with a bet also has
	// rows in the ledger, and those refuse the move.
	"casino_solo_rounds",
	"chat_player_lines",
	"chat_reads",
	"forum_reads",
	"forum_views",
	"game_events",
	"game_presences",
	"heartbeat_players",
	"hub_views",
	"idempotency_records",
	"launcher_presence",
	// Every Titan 3 player is given the same medals on their first sign-in.
	"medal_grants",
	"notifications",
	"patch_views",
	// Who came by the profile, as counts: written by the visits of others.
	"profile_insight_days",
	"rate_limits",
	"section_seens",
	"server_connects",
	"server_disconnects",
	// The order of a feed that was opened, kept for a day.
	"social_feed_rankings",
	"social_profile_viewers",
	"steam_ban_checks",
	"tf2_backpack_snapshots",
	"web_push_subscriptions",
]);

/** Hold a copy of each automatic medal; any other item refuses the move. */
const MEDAL_COLLECTIONS = new Set([
	"found_entries",
	"item_drops",
	"item_history",
	"store_inventory",
]);

/** The account itself, and the record of moves (./blockers.ts reads that). */
const NOT_COUNTED = new Set(["account_moves", "user"]);

const count = async (
	model: Pick<Model<unknown>, "collection">,
	filter: Filter
): Promise<number> =>
	await model.collection.countDocuments(filter, {
		limit: COUNT_CAP + 1,
		maxTimeMS: COUNT_MAX_MS,
	});

const toCount = (collection: string, rows: number): AccountMoveCount => ({
	capped: rows > COUNT_CAP,
	collection,
	count: Math.min(rows, COUNT_CAP),
});

async function inBatches<T, R>(
	items: readonly T[],
	run: (item: T) => Promise<R>
): Promise<R[]> {
	const out: R[] = [];
	for (let i = 0; i < items.length; i += BATCH) {
		// biome-ignore lint/performance/noAwaitInLoops: a few collections at a time
		out.push(...(await Promise.all(items.slice(i, i + BATCH).map(run))));
	}
	return out;
}

/** The rows of one collection that are this account's own. */
function ownRows(plan: CollectionPlan, subject: Subject): Filter | null {
	// The history of a copy names its holders in one list.
	if (plan.collection === "item_history") {
		return { userIds: subject.userId };
	}
	const or = ownKeys(plan, subject);
	// Without any: the account itself, which is found by its _id.
	return or.length > 0 ? { $or: or } : ownerFilter(plan, subject);
}

/** What the player has: `moves` stays theirs, `kept` keeps the old SteamID64. */
export async function playerRows(
	subject: Subject
): Promise<{ kept: AccountMoveCount[]; moves: AccountMoveCount[] }> {
	const plans = accountPlans().filter(
		(plan) => !SWITCHED_COLLECTIONS.has(plan.collection)
	);
	const counts = await inBatches(plans, async (plan) => {
		const filter = ownRows(plan, subject);
		const rows = filter ? await count(plan.model, filter) : 0;
		return toCount(plan.collection, rows);
	});
	const present = counts.filter((row) => row.count > 0);
	return {
		kept: present.filter((row) => KEPT_COLLECTIONS.has(row.collection)),
		moves: present.filter((row) => !KEPT_COLLECTIONS.has(row.collection)),
	};
}

/**
 * Where to look for what the new account has: own rows, named party, SteamID64.
 * After the move the old SteamID64 is on it, and payments and staff logs of the
 * player still name that one on purpose: there only the user id counts.
 * `movedTo` is the player's new SteamID64 then, and null before the move.
 */
function targetFilters(subject: Subject, movedTo: string | null) {
	const byCollection = new Map<
		string,
		{ model: Model<unknown>; or: Filter[] }
	>();
	const add = (collection: string, model: Model<unknown>, or: Filter[]) => {
		const entry = byCollection.get(collection) ?? { model, or: [] };
		entry.or.push(...or);
		byCollection.set(collection, entry);
	};
	for (const plan of accountPlans()) {
		if (plan.collection === "item_history") {
			add(plan.collection, plan.model, [{ userIds: subject.userId }]);
			continue;
		}
		const own =
			movedTo && KEPT_COLLECTIONS.has(plan.collection)
				? { ...subject, steamId: null }
				: subject;
		add(plan.collection, plan.model, [
			...ownKeys(plan, own, movedTo),
			...plan.partyIds.map((path) => ({
				[path]: { $in: [subject.userId, String(subject.userId)] },
			})),
		]);
	}
	for (const at of steamPaths()) {
		if (at.live) {
			add(at.collection, at.model, [{ [at.path]: subject.steamId }]);
		}
	}
	return [...byCollection]
		.filter(([name, { or }]) => or.length > 0 && !NOT_COUNTED.has(name))
		.map(([collection, entry]) => ({ collection, ...entry }));
}

/** The items the medal sync gives by itself. */
export async function medalItemIds(
	session: Session | null = null
): Promise<mongoose.Types.ObjectId[]> {
	const rows = await StoreItemModel.find(
		{ medalKey: { $type: "string" } },
		{ _id: 1 }
	)
		.session(session)
		.lean();
	return rows.map((row) => row._id);
}

export interface TargetRows {
	/** Refuses the move. */
	clashes: AccountMoveCount[];
	/** Harmless: stays on the account that is locked. */
	leftBehind: AccountMoveCount[];
}

/** Everything the new Steam account's own account already has. */
export async function targetRows(
	subject: Subject,
	{ movedTo = null }: { movedTo?: string | null } = {}
): Promise<TargetRows> {
	const medals = await medalItemIds();
	const clashes: AccountMoveCount[] = [];
	const leftBehind: AccountMoveCount[] = [];
	const filters = targetFilters(subject, movedTo);
	await inBatches(filters, async ({ collection, model, or }) => {
		const all = await count(model, { $or: or });
		if (all === 0) {
			return;
		}
		if (HARMLESS_COLLECTIONS.has(collection)) {
			if (!SWITCHED_COLLECTIONS.has(collection)) {
				leftBehind.push(toCount(collection, all));
			}
			return;
		}
		const real = MEDAL_COLLECTIONS.has(collection)
			? await count(model, { $or: or, itemId: { $nin: medals } })
			: all;
		if (real > 0) {
			clashes.push(toCount(collection, real));
		} else {
			leftBehind.push(toCount(collection, all));
		}
	});
	const [values, links] = await Promise.all([
		profileValues(subject.userId),
		AccountModel.countDocuments({
			providerId: { $ne: "steam" },
			userId: subject.userId,
		}),
	]);
	if (values > 0) {
		clashes.push(toCount("profiles", values));
	}
	if (links > 0) {
		clashes.push(toCount("account", links));
	}
	const byName = (a: AccountMoveCount, b: AccountMoveCount) =>
		a.collection.localeCompare(b.collection);
	return { clashes: clashes.sort(byName), leftBehind: leftBehind.sort(byName) };
}
