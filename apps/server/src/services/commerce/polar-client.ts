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

/** The subscription fields the gateway reads (Polar's JSON: ISO dates). */
interface PolarSubscriptionFields {
	cancel_at_period_end: boolean;
	current_period_end: string | null;
	id: string;
	status: string;
}

/** Per-call options the gateway passes (the SDK's RequestOptions). */
export interface PolarCallOptions {
	/** Seconds (the SDK's unit). */
	timeout: number;
}

/**
 * The two subscription calls a renewal stop makes, typed as narrowly as the
 * gateway uses them. The SDK's `polar.subscriptions` satisfies it.
 */
export interface PolarSubscriptionsApi {
	/** Every matching subscription, one page (request) at a time. */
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
 * The client has no timeout of its own (see @hype/auth/lib/payments), and
 * the job keeps its lock while a run waits, so a hang ends as a failed
 * attempt that is retried like any other.
 */
export const POLAR_CALL_TIMEOUT_MS = 20_000;

/** Polar's page size limit for list endpoints. */
const PAGE_SIZE = 100;

/** Polar error codes (the `error` field of a 4xx body) that are outcomes, not failures. */
const OUTCOME_BY_ERROR: Record<string, "already_ending" | "gone"> = {
	AlreadyCanceledSubscription: "already_ending",
	ResourceNotFound: "gone",
};

/** The error code of a Polar 4xx answer (the SDK keeps the body on `error`). */
function polarErrorCode(error: unknown): string | undefined {
	if (!(error instanceof Error && "error" in error)) {
		return;
	}
	const body = error.error;
	return body && typeof body === "object" && "error" in body
		? String(body.error)
		: undefined;
}

const dateOrNull = (iso: string | null) => (iso ? new Date(iso) : null);

const toRenewal = (sub: PolarSubscriptionFields): PolarRenewal => ({
	cancelAtPeriodEnd: sub.cancel_at_period_end,
	currentPeriodEnd: dateOrNull(sub.current_period_end),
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
			const found: PolarRenewal[] = [];
			for await (const sub of api.iterList(
				{
					active: true,
					external_customer_id: userId,
					limit: PAGE_SIZE,
				},
				options
			)) {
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
					currentPeriodEnd: dateOrNull(sub.current_period_end),
					outcome: "set_to_end",
				};
			} catch (error) {
				const code = polarErrorCode(error);
				const outcome = code ? OUTCOME_BY_ERROR[code] : undefined;
				if (outcome) {
					return { currentPeriodEnd: null, outcome };
				}
				throw error;
			}
		},
	};
}
