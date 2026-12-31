/// <reference types="bun" />
// The time left on an order is a time of titan.tf: it is right on a PC whose
// clock is not (#6235).
import { afterEach, expect, test } from "bun:test";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";
import { learnServerClock } from "@/lib/server-clock";

import type { KeyOrder } from "../types";
import { OrderCard } from "./order-card";

const MINUTE = 60_000;

/** titan.tf's clock is `ms` ahead of this device's. */
const serverAheadBy = (ms: number) =>
	learnServerClock(
		new Headers({ date: new Date(Date.now() + ms).toUTCString() }),
		true
	);

const noop = () => undefined;

/** A waiting order that closes `ms` from now by this device's clock. */
function markup(ms: number): string {
	const order: KeyOrder = {
		acceptedAt: null,
		bonusMonth: false,
		botOffer: null,
		botSteamId: "76561198000000000",
		code: "TITAN-K7Q2-M9XA",
		createdAt: new Date().toISOString(),
		expiresAt: new Date(Date.now() + ms).toISOString(),
		failureReason: null,
		fulfilledAt: null,
		give: "refined",
		id: "o1",
		itemCount: 5,
		lastDecline: null,
		months: 0,
		payout: 4500,
		plusUntil: null,
		product: "gems",
		refundedAt: null,
		status: "pending",
		stuck: false,
		tradeOfferId: null,
		tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=x",
	};
	return renderToStaticMarkup(
		<QueryClientProvider client={createQueryClient({ me: null })}>
			<OrderCard
				asking={false}
				botSendsOffers={false}
				cancelling={false}
				onAskOffer={noop}
				onCancel={noop}
				onDone={noop}
				onSendMyself={noop}
				order={order}
				paused={false}
				switching={false}
			/>
		</QueryClientProvider>
	);
}

afterEach(() => serverAheadBy(0));

test("a PC that is 40 minutes fast still shows the time left", () => {
	serverAheadBy(-40 * MINUTE);
	expect(markup(-10 * MINUTE)).not.toContain("closing");
});

test("a PC that is 40 minutes slow sees that the order closes", () => {
	serverAheadBy(40 * MINUTE);
	expect(markup(10 * MINUTE)).toContain("closing");
});
