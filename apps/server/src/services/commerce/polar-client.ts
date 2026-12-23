// The server's Polar API client (one per process, made on first use) and the
// renewal-stop gateway on top of it (./renewal-stop-run). Checkouts use the
// same client (routes/commerce/integrations.ts).
import { createPolarClient } from "@hype/auth/lib/payments";

import { ENV } from "../../env.server";
import type { PolarRenewal, RenewalGateway } from "./renewal-stop-run";

let polar: ReturnType<typeof createPolarClient> | null = null;

/** The Polar client, from POLAR_ACCESS_TOKEN / POLAR_SERVER. */
export const polarClient = () => {
	polar ??= createPolarClient(ENV);
	return polar;
};

interface PolarSubscriptionFields {
	cancel_at_period_end: boolean;
	current_period_end: string | null;
	id: string;
	status: string;
}

/** Per-call options the gateway passes (the SDK's RequestOptions). */
export interface PolarCallOptions {
	/** Seconds. */
	timeout: number;
}

/**
 * The two subscription calls a renewal stop makes, typed as narrowly as the
 * gateway uses them. The SDK's `polar.subscriptions` satisfies it.
 */
export interface PolarSubscriptionsApi {
	/** Every subscription, page after page. */
	iterList: (
		query: {
			active: boolean;
			external_customer_id: string;
			limit: number;
		},
		options: PolarCallOptions
	) => AsyncIterable<PolarSubscriptionFields>;
	update: (
		id: string,
		body: { cancel_at_period_end: true },
		options: PolarCallOptions
	) => Promise<PolarSubscriptionFields>;
}

/**
 * Longest wait for one Polar request (each page of a list counts as one).
 * The job keeps its lock while a run waits, so a hang ends as a failed attempt
 * that is retried like any other.
 */
export const POLAR_CALL_TIMEOUT_MS = 20_000;

/** Polar's page size limit for list endpoints. */
const PAGE_SIZE = 100;

/** Polar's error codes that are outcomes, not failures. */
const OUTCOME_BY_ERROR: Record<string, "already_ending" | "gone"> = {
	AlreadyCanceledSubscription: "already_ending",
	ResourceNotFound: "gone",
};

/**
 * Polar's code for a refusal. One SDK class can stand for several codes (a 403
 * on an update is `SubscriptionsUpdate403Error`), so the answer's own `error`
 * field comes first and the class name after it.
 */
function codeOf(error: unknown): string {
	if (!(error instanceof Error)) {
		return "";
	}
	const answer: unknown = "error" in error ? error.error : null;
	return typeof answer === "object" &&
		answer !== null &&
		"error" in answer &&
		typeof answer.error === "string"
		? answer.error
		: error.name;
}

const periodEndOf = (sub: PolarSubscriptionFields) =>
	sub.current_period_end ? new Date(sub.current_period_end) : null;

const toRenewal = (sub: PolarSubscriptionFields): PolarRenewal => ({
	cancelAtPeriodEnd: sub.cancel_at_period_end,
	currentPeriodEnd: periodEndOf(sub),
	id: sub.id,
	status: sub.status,
});

/** Renewal-stop gateway over Polar's subscriptions API. */
export function polarRenewalGateway(
	api: PolarSubscriptionsApi = polarClient().subscriptions,
	timeoutMs = POLAR_CALL_TIMEOUT_MS
): RenewalGateway {
	const options: PolarCallOptions = { timeout: timeoutMs / 1000 };
	return {
		activeSubscriptions: async (userId) => {
			const subscriptions = api.iterList(
				{
					active: true,
					external_customer_id: userId,
					limit: PAGE_SIZE,
				},
				options
			);
			const found: PolarRenewal[] = [];
			for await (const sub of subscriptions) {
				found.push(toRenewal(sub));
			}
			return found;
		},
		endAtPeriodEnd: async (subscriptionId) => {
			try {
				const sub = await api.update(
					subscriptionId,
					{ cancel_at_period_end: true },
					options
				);
				return {
					currentPeriodEnd: periodEndOf(sub),
					outcome: "set_to_end",
				};
			} catch (error) {
				const outcome = OUTCOME_BY_ERROR[codeOf(error)];
				if (outcome) {
					return { currentPeriodEnd: null, outcome };
				}
				throw error;
			}
		},
	};
}
