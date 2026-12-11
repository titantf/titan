// Work after an event transaction committed (ARCHITECTURE.md §5.3, §7.2,
// §9.2): hot values and notices into the batch response, section revs at the
// commit's cluster time, budget usage and warnings, and the handlers'
// `ctx.afterCommit` hooks. A failing step is logged, never undone.
import type { EventEnvelope } from "@hype/game-contract";

import type { BatchState } from "./batch-state";
import type { BudgetUsage } from "./budgets";
import { addBudgetUsage, warnBudget } from "./budgets";
import type { AttemptState } from "./event-ctx";
import { bulkBumpRevs, bumpRevs, revFromDate, revFromTimestamp } from "./revs";

export async function runAfterCommit(
	b: BatchState,
	env: EventEnvelope,
	state: AttemptState,
	operationTime: unknown,
	usage: BudgetUsage
): Promise<void> {
	const rev = revFromTimestamp(operationTime) ?? revFromDate(new Date());
	for (const [steamId, values] of state.hot) {
		b.hot.set(steamId, { ...(b.hot.get(steamId) ?? {}), ...values });
	}
	b.notices.push(...state.notices);
	const work: Promise<unknown>[] = [
		addBudgetUsage(b.server._id, state.meter.flow, b.receivedAt),
		warnBudget(b.server, usage, state.meter.flow, b.receivedAt),
	];
	for (const [steamId, sections] of state.touched) {
		const list = [...sections];
		const revs = b.revs.get(steamId) ?? {};
		for (const s of list) {
			revs[s] = revs[s] && revs[s] > rev ? revs[s] : rev;
		}
		b.revs.set(steamId, revs);
		if (!b.deferRevs) {
			work.push(bumpRevs(steamId, list, rev));
		}
	}
	for (const fn of state.afterCommit) {
		work.push(
			Promise.resolve()
				.then(fn)
				.catch((err: unknown) =>
					b.log(`[game] afterCommit of ${env.type} ${env.id} failed`, err)
				)
		);
	}
	const settled = await Promise.allSettled(work);
	for (const s of settled) {
		if (s.status === "rejected") {
			b.log(`[game] after-commit step of ${env.id} failed`, s.reason);
		}
	}
}

/** Raise the revs collected in `b.revs` (deferred per-event bumps), one bulkWrite. */
export async function flushBatchRevs(b: BatchState): Promise<void> {
	const bumps = new Map<string, Map<string, string>>();
	for (const [steamId, revs] of b.revs) {
		bumps.set(steamId, new Map(Object.entries(revs)));
	}
	await bulkBumpRevs(bumps);
}
