// Polar webhook handlers (owned by the commerce package).
//
// The `webhooks()` plugin in ../index.ts verifies the signature
// (POLAR_WEBHOOK_SECRET) and calls these. Fulfilment needs the app's services
// (wallet, inventory, notifications), so the API server registers an
// implementation at startup with `registerPolarFulfilment()`
// (apps/server/src/services/commerce/polar.ts). Implementations must be
// idempotent per Polar order / subscription id (webhooks are redelivered).
//
// Throwing makes Better Auth answer non-2xx so Polar retries the delivery.
import type { WebhooksOptions } from "@polar-sh/better-auth";

import {
	type PolarOrder,
	type PolarSubscription,
	toPolarOrder,
	toPolarSubscription,
} from "./polar-payloads";

export type { PolarOrder, PolarSubscription } from "./polar-payloads";

type Handler<K extends keyof WebhooksOptions> = NonNullable<WebhooksOptions[K]>;

export type PolarCustomerState = Parameters<
	Handler<"onCustomerStateChanged">
>[0]["data"];

/** `updated`: any other change (a renewal, a failed payment, a resumed plan). */
export type SubscriptionEvent = "active" | "canceled" | "revoked" | "updated";

/** What failed: the webhook event and the Polar object it was about. */
export interface PolarFailure {
	event: string;
	id: string | null;
}

export interface PolarFulfilment {
	customerStateChanged?: (state: PolarCustomerState) => Promise<void>;
	/**
	 * Called with every fulfilment error before it is rethrown (Polar then
	 * redelivers). The plugin itself only prints the message, so this is where
	 * the structured, alertable error event is written.
	 */
	onFailure?: (failure: PolarFailure, error: unknown) => void;
	orderPaid: (order: PolarOrder) => Promise<void>;
	orderRefunded: (order: PolarOrder) => Promise<void>;
	subscriptionChanged: (
		subscription: PolarSubscription,
		event: SubscriptionEvent
	) => Promise<void>;
}

let fulfilment: PolarFulfilment | null = null;

/**
 * Called once by the API server (commerce routes module) at startup. Tests pass
 * null to take it away again: test files share this module.
 */
export function registerPolarFulfilment(impl: PolarFulfilment | null): void {
	fulfilment = impl;
}

function requireFulfilment(): PolarFulfilment {
	if (!fulfilment) {
		// No implementation registered → fail so Polar redelivers later.
		throw new Error("Polar fulfilment is not registered");
	}
	return fulfilment;
}

/** Run a handler; report a failure (event + Polar id) before rethrowing. */
async function fulfil(
	event: string,
	id: string | null | undefined,
	run: (impl: PolarFulfilment) => Promise<void> | undefined
): Promise<void> {
	const impl = requireFulfilment();
	try {
		await run(impl);
	} catch (error) {
		try {
			impl.onFailure?.({ event, id: id ?? null }, error);
		} catch {
			// Reporting must not mask the fulfilment error.
		}
		throw error;
	}
}

export const onOrderPaid: Handler<"onOrderPaid"> = (payload) =>
	fulfil("order.paid", payload.data.id, (f) =>
		f.orderPaid(toPolarOrder(payload.data))
	);

export const onOrderRefunded: Handler<"onOrderRefunded"> = (payload) =>
	fulfil("order.refunded", payload.data.id, (f) =>
		f.orderRefunded(toPolarOrder(payload.data))
	);

export const onSubscriptionActive: Handler<"onSubscriptionActive"> = (
	payload
) =>
	fulfil("subscription.active", payload.data.id, (f) =>
		f.subscriptionChanged(toPolarSubscription(payload.data), "active")
	);

export const onSubscriptionCanceled: Handler<"onSubscriptionCanceled"> = (
	payload
) =>
	fulfil("subscription.canceled", payload.data.id, (f) =>
		f.subscriptionChanged(toPolarSubscription(payload.data), "canceled")
	);

export const onSubscriptionRevoked: Handler<"onSubscriptionRevoked"> = (
	payload
) =>
	fulfil("subscription.revoked", payload.data.id, (f) =>
		f.subscriptionChanged(toPolarSubscription(payload.data), "revoked")
	);

export const onSubscriptionUpdated: Handler<"onSubscriptionUpdated"> = (
	payload
) =>
	fulfil("subscription.updated", payload.data.id, (f) =>
		f.subscriptionChanged(toPolarSubscription(payload.data), "updated")
	);

export const onCustomerStateChanged: Handler<"onCustomerStateChanged"> = async (
	payload
) => {
	if (!fulfilment?.customerStateChanged) {
		return;
	}
	await fulfil("customer.state_changed", payload.data.id, (f) =>
		f.customerStateChanged?.(payload.data)
	);
};
