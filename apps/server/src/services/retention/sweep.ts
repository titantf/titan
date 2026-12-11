// The retention sweep: applies every rule (./rules) in the mode the switch
// gives (./switch). Before anything else every rule passes the guard (only
// allow-listed collections, never a protected one) and the floor (no cutoff
// younger than its period); "off" stops right there, without reading the
// database. "count" only reads. "delete" walks each rule's rows oldest first
// in batches, re-checks every row against the rule when deleting it (or, for
// a "close" rule, closing it), and stops at the per-run cap. Holds are read
// again before each rule.
import type { Holds } from "./holds";
import { loadHolds } from "./holds";
import type { LastIpOutcome } from "./last-ip";
import { dropProfileLastIp } from "./last-ip";
import { retentionCutoff } from "./periods";
import type {
	Filter,
	RemoveResult,
	RetentionRule,
	Row,
	RuleAction,
	RuleContext,
} from "./rule";
import { assertRuleSafe, ruleCollection, ruleName } from "./rule";
import { RETENTION_RULES } from "./rules";
import type { RetentionLimits, RetentionMode } from "./switch";
import { pauseBetweenBatches, retentionLimits } from "./switch";

export interface RuleOutcome {
	/** What the rule does to its rows: delete them, or close them (tickets). */
	action: RuleAction;
	/** "delete": the run reached its cap; older rows may remain for the next run. */
	capReached?: boolean;
	/** "delete", close rule: rows closed by this run. */
	closed?: number;
	collection: string;
	cutoff: string;
	/** "delete", delete rule: rows deleted by this run. */
	deleted?: number;
	/** Dependent rows deleted ("delete") or that would be ("count"). */
	dependents: Record<string, number>;
	/** "count": rows older than the cutoff that a hold (or an exemption) keeps. */
	held?: number;
	/** Rows older than the cutoff when the rule started, held ones included. */
	older: number;
	/** The rule's name (its collection, unless two rules share one). */
	rule: string;
	/** The job was stopped (timeout or shutdown) before the rule finished. */
	stopped?: boolean;
	/** "count", close rule: rows a deleting run would close (before its cap). */
	wouldClose?: number;
	/** "count", delete rule: rows a deleting run would remove (before its cap). */
	wouldDelete?: number;
}

export interface RetentionReport {
	collections: RuleOutcome[];
	holds: Omit<Holds, "names" | "steamIds" | "userIds"> & { players: number };
	lastIp: LastIpOutcome;
	mode: RetentionMode;
}

export interface RetentionOptions {
	/** Per rule name, an older cutoff than the period gives (never younger). */
	cutoffs?: Readonly<Record<string, Date>>;
	limits?: Partial<RetentionLimits>;
	log?: (message: string, data?: Record<string, unknown>) => void;
	mode: RetentionMode;
	/** The rules to apply; the guard and the floor check them all the same. */
	rules?: readonly RetentionRule[];
	signal?: AbortSignal;
}

const addCounts = (
	into: Record<string, number>,
	more: Record<string, number> = {}
) => {
	for (const [key, value] of Object.entries(more)) {
		into[key] = (into[key] ?? 0) + value;
	}
};

/** Rows after `row` in the walk order (age field, then `_id`). */
function after(rule: RetentionRule, row: Row): Filter {
	if (rule.ageField === "_id") {
		return { _id: { $gt: row._id } };
	}
	const age = row[rule.ageField];
	return {
		$or: [
			{ [rule.ageField]: { $gt: age } },
			{ _id: { $gt: row._id }, [rule.ageField]: age },
		],
	};
}

/** The next batch of a rule's walk (exported for the query-plan test). */
export function batchCursor(
	rule: RetentionRule,
	filter: Filter,
	last: Row | undefined,
	limit: number
) {
	// The age field sorts first (key order is insertion order).
	const sort: Record<string, 1> =
		rule.ageField === "_id" ? { _id: 1 } : { [rule.ageField]: 1, _id: 1 };
	return rule.model.collection.find(
		last ? { $and: [filter, after(rule, last)] } : filter,
		{
			limit,
			projection: { [rule.ageField]: 1, ...rule.projection },
			sort,
		}
	);
}

const nextBatch = (
	rule: RetentionRule,
	filter: Filter,
	last: Row | undefined,
	limit: number
): Promise<Row[]> =>
	batchCursor(rule, filter, last, limit).toArray() as Promise<Row[]>;

async function deletable(rule: RetentionRule, rows: Row[], ctx: RuleContext) {
	const kept = rule.keep ? await rule.keep(rows, ctx) : new Set<string>();
	return rows.filter((r) => !kept.has(String(r._id))).map((r) => r._id);
}

const removeByDefault =
	(rule: RetentionRule) =>
	async (ids: Row["_id"][], filter: Filter): Promise<RemoveResult> => ({
		deleted: (
			await rule.model.collection.deleteMany({
				$and: [{ _id: { $in: ids } }, filter],
			})
		).deletedCount,
	});

async function countRule(
	rule: RetentionRule,
	ctx: RuleContext,
	filter: Filter,
	limits: RetentionLimits,
	signal?: AbortSignal
) {
	const dependents: Record<string, number> = {};
	if (!(rule.keep || rule.countDependents)) {
		const wouldDelete = await rule.model.collection.countDocuments(filter);
		return { dependents, wouldDelete };
	}
	let wouldDelete = 0;
	let last: Row | undefined;
	while (!signal?.aborted) {
		// biome-ignore lint/performance/noAwaitInLoops: keyset batches are sequential by nature
		const rows = await nextBatch(rule, filter, last, limits.batchSize);
		const ids = await deletable(rule, rows, ctx);
		wouldDelete += ids.length;
		if (rule.countDependents && ids.length > 0) {
			addCounts(dependents, await rule.countDependents(ids));
		}
		last = rows.at(-1);
		if (rows.length < limits.batchSize) {
			return { dependents, wouldDelete };
		}
	}
	return { dependents, stopped: true, wouldDelete };
}

async function deleteRule(
	rule: RetentionRule,
	ctx: RuleContext,
	filter: Filter,
	limits: RetentionLimits,
	signal?: AbortSignal
) {
	const remove = rule.remove ?? removeByDefault(rule);
	const dependents: Record<string, number> = {};
	let deleted = 0;
	let last: Row | undefined;
	for (;;) {
		const limit = Math.min(limits.batchSize, limits.maxPerRun - deleted);
		if (limit <= 0) {
			return { capReached: true, deleted, dependents };
		}
		if (signal?.aborted) {
			return { deleted, dependents, stopped: true };
		}
		// biome-ignore lint/performance/noAwaitInLoops: keyset batches are sequential by nature
		const rows = await nextBatch(rule, filter, last, limit);
		const ids = await deletable(rule, rows, ctx);
		if (ids.length > 0) {
			const result = await remove(ids, filter, ctx);
			deleted += result.deleted;
			addCounts(dependents, result.dependents);
		}
		last = rows.at(-1);
		if (rows.length < limit) {
			return { deleted, dependents };
		}
		await pauseBetweenBatches(limits.pauseMs);
	}
}

/** A run's tally under the rule's action: rows closed, or rows deleted. */
const done = (rule: RetentionRule, rows: number) =>
	rule.action === "close" ? { closed: rows } : { deleted: rows };

/** A count's tally under the rule's action. */
const would = (rule: RetentionRule, rows: number) =>
	rule.action === "close" ? { wouldClose: rows } : { wouldDelete: rows };

async function applyRule(
	rule: RetentionRule,
	cutoff: Date,
	options: RetentionOptions & { mode: "count" | "delete" },
	limits: RetentionLimits
): Promise<{ holds: Holds; outcome: RuleOutcome }> {
	const now = new Date();
	const holds = await loadHolds(now);
	const ctx: RuleContext = { cutoff, holds, now };
	const expired = rule.expired(cutoff);
	const filter: Filter = { $and: [expired, await rule.notHeld(ctx)] };
	const older = await rule.model.collection.countDocuments(expired);
	const base = {
		action: rule.action ?? "delete",
		collection: ruleCollection(rule),
		cutoff: cutoff.toISOString(),
		older,
		rule: ruleName(rule),
	};
	if (options.mode === "count") {
		const { wouldDelete: rows, ...counted } = await countRule(
			rule,
			ctx,
			filter,
			limits,
			options.signal
		);
		const outcome = { ...base, ...counted, ...would(rule, rows) };
		return { holds, outcome: { ...outcome, held: older - rows } };
	}
	const { deleted: rows, ...swept } = await deleteRule(
		rule,
		ctx,
		filter,
		limits,
		options.signal
	);
	return { holds, outcome: { ...base, ...swept, ...done(rule, rows) } };
}

/**
 * Run the sweep. Throws before touching the database when a rule deletes from
 * or writes to a collection off the allow-list or a protected one, or a cutoff
 * is younger than its period.
 */
export async function runRetention(
	options: RetentionOptions
): Promise<RetentionReport | { mode: "off" }> {
	const rules = options.rules ?? RETENTION_RULES;
	const cutoffs = rules.map((rule) => {
		assertRuleSafe(rule);
		const name = ruleName(rule);
		return retentionCutoff(name, rule.days, options.cutoffs?.[name]);
	});
	const { mode } = options;
	if (mode === "off") {
		return { mode };
	}
	const limits = retentionLimits(options.limits);
	const collections: RuleOutcome[] = [];
	let holds: Holds | undefined;
	for (const [i, rule] of rules.entries()) {
		const cutoff = cutoffs[i] as Date;
		// biome-ignore lint/performance/noAwaitInLoops: one collection at a time keeps the load low
		const applied = await applyRule(rule, cutoff, { ...options, mode }, limits);
		const { outcome } = applied;
		({ holds } = applied);
		collections.push(outcome);
		options.log?.(`retention ${mode} ${outcome.rule}`, { ...outcome });
	}
	const lastIp = await dropProfileLastIp(mode, limits, options.signal);
	options.log?.(`retention ${mode} profiles.lastIp`, { ...lastIp });
	const held = holds ?? (await loadHolds(new Date()));
	return {
		collections,
		holds: {
			activeBans: held.activeBans,
			openTickets: held.openTickets,
			players: held.userIds.size,
		},
		lastIp,
		mode,
	};
}
