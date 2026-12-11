// Break the Safe read models (legacy load_breakthesafe*.php, update_safe.php,
// get_key_status.php, load_new_attempts.php, load_breakthesafe_fair.php).
import type { HistorySort, SafeOutcome } from "@hype/contracts/casino-history";
import { SAFE_RULES, SafeAttemptModel, SafeModel } from "@hype/db";

import {
	allOf,
	LIST_SEARCH_MAX_TIME_MS,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import { historyOrder, historySearchFilter } from "../core/list-search-history";
import { searchedRows } from "../core/list-search-total";
import { summaryOf, userSummaries } from "./common";
import type { SafeDoc } from "./safe";
import { ensureActiveSafe, safeHash } from "./safe";

const durationOf = (s: SafeDoc): number | null =>
	s.endedAt
		? Math.round((s.endedAt.getTime() - s.startedAt.getTime()) / 1000)
		: null;

const publicSafe = (s: SafeDoc) => ({
	attemptCount: s.attemptCount,
	endedAt: s.endedAt ?? null,
	hash: s.hash,
	id: String(s._id),
	number: s.number,
	pot: s.pot,
	publicSeed: s.publicSeed,
	startedAt: s.startedAt,
	status: s.status,
});

/** Current safe panel (load_breakthesafe.php / update_safe.php). */
export async function currentSafeView(viewer?: { id: string } | null) {
	const safe = await ensureActiveSafe();
	const [tried, previous, myAttempts] = await Promise.all([
		SafeAttemptModel.find({ safeId: safe._id }, { _id: 0, code: 1 }).lean(),
		SafeModel.findOne({
			number: { $lt: safe.number },
			status: { $in: ["unlocked", "exploded"] },
		})
			.sort({ number: -1 })
			.lean<SafeDoc>(),
		viewer
			? SafeAttemptModel.countDocuments({
					safeId: safe._id,
					userId: viewer.id,
				})
			: Promise.resolve(0),
	]);
	const users = await userSummaries([previous?.winnerId]);
	const lastAttempt = await SafeAttemptModel.findOne({ safeId: safe._id })
		.sort({ _id: -1 })
		.lean();
	return {
		/** Legacy "chance": share of the keyspace already tried (entries / 9999 * 100). */
		chance: (tried.length / SAFE_RULES.chanceDenominator) * 100,
		lastAttemptId: lastAttempt ? String(lastAttempt._id) : null,
		myAttempts,
		previous: previous
			? {
					...publicSafe(previous),
					durationSec: durationOf(previous),
					winner: summaryOf(users, previous.winnerId),
				}
			: null,
		rules: SAFE_RULES,
		safe: publicSafe(safe),
		triedCodes: tried.map((t) => t.code).sort((a, b) => a - b),
	};
}

/** Attempts feed: newest first, or only those after `after` (polling, load_new_attempts.php). */
export async function listAttempts(
	safeId: string,
	opts: { after?: string; limit: number }
) {
	const filter: Record<string, unknown> = { safeId };
	if (opts.after) {
		filter._id = { $gt: opts.after };
	}
	const rows = await SafeAttemptModel.find(filter)
		.sort({ _id: -1 })
		.limit(opts.limit)
		.lean();
	const users = await userSummaries(rows.map((r) => r.userId));
	return rows.map((r) => ({
		code: r.code,
		createdAt: r.createdAt,
		id: String(r._id),
		user: summaryOf(users, r.userId),
	}));
}

/** Options of the safe history list (all optional but the page size). */
export interface SafeHistoryQuery {
	cursor?: string;
	limit: number;
	/** Only safes that ended this way. */
	outcome?: SafeOutcome;
	/** Words naming the opener (name or SteamID) or the safe number. */
	q?: string;
	sort?: HistorySort;
}

/**
 * Ended safes (load_breakthesafe_history.php), cursor-paginated, with reveal
 * data. A search adds `total`, the number of matching safes.
 */
export async function safeHistory(opts: SafeHistoryQuery) {
	const words = searchWords(opts.q);
	const order = historyOrder(opts.sort ?? "newest", opts.cursor);
	const { docs, total } = await underSearchCap(words, async () => {
		const match = allOf(
			{ status: opts.outcome ?? { $in: ["unlocked", "exploded"] } },
			await historySearchFilter(SafeModel, words, {
				number: "number",
				players: ["winnerId"],
			})
		);
		return await searchedRows(words, opts.cursor, {
			count: () =>
				SafeModel.countDocuments(match).maxTimeMS(LIST_SEARCH_MAX_TIME_MS),
			rows: () =>
				SafeModel.find(allOf(match, order.cursor))
					.select("+code +serverSeed")
					.sort(order.sort)
					.limit(opts.limit + 1)
					.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
					.lean<SafeDoc[]>(),
		});
	});
	const page = order.page(docs, opts.limit, (s) => s.number);
	const users = await userSummaries(page.items.map((r) => r.winnerId));
	return {
		items: page.items.map((s) => ({
			...publicSafe(s),
			code: s.code,
			durationSec: durationOf(s),
			serverSeed: s.serverSeed,
			winner: summaryOf(users, s.winnerId),
		})),
		nextCursor: page.nextCursor,
		...total,
	};
}

/** Verify a round by hash (load_breakthesafe_fair.php). Only ended rounds reveal seeds. */
export async function verifySafe(hash: string) {
	const safe = await SafeModel.findOne({ hash: hash.toLowerCase() })
		.select("+code +serverSeed")
		.lean<SafeDoc>();
	if (!safe) {
		return { found: false as const };
	}
	if (safe.status === "active") {
		return { ended: false as const, found: true as const, number: safe.number };
	}
	const users = await userSummaries([safe.winnerId]);
	const recomputed = safeHash(
		safe.serverSeed,
		safe.publicSeed,
		safe.number,
		safe.code
	);
	return {
		code: safe.code,
		ended: true as const,
		endedAt: safe.endedAt ?? null,
		found: true as const,
		hash: safe.hash,
		number: safe.number,
		pot: safe.pot,
		publicSeed: safe.publicSeed,
		recomputedHash: recomputed,
		serverSeed: safe.serverSeed,
		startedAt: safe.startedAt,
		status: safe.status,
		valid: recomputed === safe.hash,
		winner: summaryOf(users, safe.winnerId),
	};
}
