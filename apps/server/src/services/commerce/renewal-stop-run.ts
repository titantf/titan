// Renewal stops, the Polar side: one run of the job
// `commerce-stop-banned-renewals` (jobs/pkg-commerce.ts).
//
// For every due stop it asks Polar for the player's active subscriptions
// (by external customer id, which is our user id) plus any subscription the
// database still has as renewing, and sets each one that still renews, and
// whose paid period ends while the ban is still in force, to end at the end
// of that period. It never revokes and never refunds. A subscription that is
// already set to end, that Polar no longer knows, or that the ban does not
// outlast (`not_needed`, no Polar write) is an outcome, not an error, so a
// second run changes nothing. Polar's list leaves out a subscription whose
// last renewal was refused, though it goes on once the card works; the
// database still has it (CHARGING_SUBSCRIPTION), so it is set to end by id.
// A subscription the database has as renewing that Polar does not know is
// closed as `gone` too, but reported apart for a staff alert: it can mean the
// client talks to the wrong Polar organisation or server, which would close
// every stop with nothing ended. Any other failure (Polar down, timeout, 5xx)
// keeps the row pending for a later attempt; the ban itself was committed
// before and does not depend on this.
import { PlusSubscriptionModel } from "@hype/db";

import {
	banOutlasts,
	type ClaimedStop,
	claimRenewalStop,
	closeRenewalStop,
	deferRenewalStop,
	dueRenewalStops,
	type RenewalStopOutcome,
	type RenewalStopResult,
	requestMissingRenewalStops,
} from "./renewal-stops";
import { CHARGING_SUBSCRIPTION } from "./staff-perk";

/** A Polar subscription, as much as a stop needs of it. */
export interface PolarRenewal {
	cancelAtPeriodEnd: boolean;
	currentPeriodEnd: Date | null;
	id: string;
	status: string;
}

/** The Polar calls a stop makes (./polar-client in production, a fake in tests). */
export interface RenewalGateway {
	/** Active subscriptions of the customer whose external id is `userId`, every page. */
	activeSubscriptions: (userId: string) => Promise<PolarRenewal[]>;
	/**
	 * Set one subscription to end at the period end. Returns `already_ending`
	 * or `gone` when Polar says so; throws on anything that should be retried.
	 */
	endAtPeriodEnd: (
		subscriptionId: string
	) => Promise<{ currentPeriodEnd: Date | null; outcome: RenewalStopOutcome }>;
}

/** Rows handled per run at most (the next run takes the rest). */
export const RENEWAL_STOP_BATCH = 50;
/** From this many failed attempts in a row, the run reports the row as stuck. */
export const RENEWAL_STOP_ALERT_ATTEMPTS = 5;

const stillRenews = (sub: PolarRenewal) =>
	!sub.cancelAtPeriodEnd && sub.status !== "canceled";

/** What `stopRenewalsOf` found for one player. */
export interface PlayerRenewalStop {
	/** Renewing on record, but Polar answered that it does not know them. */
	notFound: string[];
	results: RenewalStopResult[];
}

/**
 * Set every subscription of the player that still renews, and that the ban
 * outlasts, to end at the period end. Calls Polar one subscription at a time.
 */
export async function stopRenewalsOf(
	stop: Pick<ClaimedStop, "banEndsAt" | "userId">,
	gateway: RenewalGateway
): Promise<PlayerRenewalStop> {
	const { userId } = stop;
	const banEndsAt = stop.banEndsAt ?? null;
	const [listed, local] = await Promise.all([
		gateway.activeSubscriptions(String(userId)),
		PlusSubscriptionModel.find(
			{ ...CHARGING_SUBSCRIPTION, userId },
			{ currentPeriodEnd: 1, polarSubscriptionId: 1 }
		).lean<{ currentPeriodEnd?: Date | null; polarSubscriptionId: string }[]>(),
	]);
	const results: RenewalStopResult[] = [];
	const end = async (id: string, currentPeriodEnd: Date | null) => {
		if (!banOutlasts(banEndsAt, currentPeriodEnd)) {
			// The ban ends first: the player can sign in and cancel it.
			results.push({
				currentPeriodEnd,
				outcome: "not_needed",
				polarSubscriptionId: id,
			});
			return;
		}
		const ended = await gateway.endAtPeriodEnd(id);
		results.push({ polarSubscriptionId: id, ...ended });
	};
	for (const sub of listed) {
		if (stillRenews(sub)) {
			// biome-ignore lint/performance/noAwaitInLoops: one Polar write at a time
			await end(sub.id, sub.currentPeriodEnd);
		} else {
			results.push({
				currentPeriodEnd: sub.currentPeriodEnd,
				outcome: "already_ending",
				polarSubscriptionId: sub.id,
			});
		}
	}
	// Renewing on record but not listed for this customer (a refused payment,
	// another Polar customer, or the list is behind): ask Polar about each one
	// directly, judged by the period end on record.
	const seen = new Set(listed.map((s) => s.id));
	for (const row of local) {
		if (!seen.has(row.polarSubscriptionId)) {
			seen.add(row.polarSubscriptionId);
			// biome-ignore lint/performance/noAwaitInLoops: one Polar write at a time
			await end(row.polarSubscriptionId, row.currentPeriodEnd ?? null);
		}
	}
	const renewingOnRecord = new Set(local.map((r) => r.polarSubscriptionId));
	const notFound = results
		.filter(
			(r) => r.outcome === "gone" && renewingOnRecord.has(r.polarSubscriptionId)
		)
		.map((r) => r.polarSubscriptionId);
	return { notFound, results };
}

export interface RenewalStopRunOptions {
	gateway: RenewalGateway;
	limit?: number;
	log?: (message: string, data?: Record<string, unknown>) => void;
	now?: Date;
	/** Stop claiming rows once aborted (job timeout, shutdown). */
	signal?: AbortSignal;
}

/** A row that keeps failing (Polar down for a while). */
export interface StuckStop {
	attempts: number;
	error: string;
	userId: string;
}

/** Subscriptions renewing on record that Polar does not know (row closed anyway). */
export interface NotFoundStop {
	polarSubscriptionIds: string[];
	userId: string;
}

export interface RenewalStopRunSummary {
	/** Rows the backstop sweep created for bans that had none. */
	backfilled: number;
	/** Rows closed (every subscription set to end, or none to end). */
	done: number;
	/** Rows that failed this run and wait for their next attempt. */
	failed: number;
	notFound: NotFoundStop[];
	stuck: StuckStop[];
}

const messageOf = (error: unknown) =>
	error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/** One run: backstop sweep, then every due row (up to `limit`). */
export async function runRenewalStops(
	options: RenewalStopRunOptions
): Promise<RenewalStopRunSummary> {
	const now = options.now ?? new Date();
	const log = options.log ?? (() => undefined);
	const summary: RenewalStopRunSummary = {
		backfilled: await requestMissingRenewalStops(now),
		done: 0,
		failed: 0,
		notFound: [],
		stuck: [],
	};
	const due = await dueRenewalStops(now, options.limit ?? RENEWAL_STOP_BATCH);
	for (const id of due) {
		if (options.signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: rows are claimed and sent to Polar one at a time
		const claim = await claimRenewalStop(id, now);
		if (!claim) {
			continue;
		}
		const userId = String(claim.userId);
		try {
			const { notFound, results } = await stopRenewalsOf(
				claim,
				options.gateway
			);
			const closed = await closeRenewalStop(claim, results, now);
			summary.done += 1;
			if (notFound.length > 0) {
				summary.notFound.push({ polarSubscriptionIds: notFound, userId });
				log("renewal stop: renewing on record but unknown to Polar", {
					polarSubscriptionIds: notFound,
					userId,
				});
			}
			log("renewal stop done", {
				closed,
				subscriptions: results.map((r) => ({
					id: r.polarSubscriptionId,
					outcome: r.outcome,
				})),
				userId,
			});
		} catch (error) {
			const message = messageOf(error);
			const next = await deferRenewalStop(claim, message, now);
			summary.failed += 1;
			log("renewal stop failed, will retry", {
				attempts: claim.attempts,
				error: message,
				nextAttemptAt: next.toISOString(),
				userId,
			});
			if (claim.attempts >= RENEWAL_STOP_ALERT_ATTEMPTS) {
				summary.stuck.push({
					attempts: claim.attempts,
					error: message,
					userId,
				});
			}
		}
	}
	return summary;
}
