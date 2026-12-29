// The last part of a withdrawal: the player accepted, and Steam says how the
// trade ends. Delivered closes it, a trade Steam took back goes to staff, and
// one without an end is reported, so that staff hear about it (#4767).
import type { Logger } from "pino";

import { audit } from "./logger";
import type { OpenPayout, PayoutBackend } from "./payout-backend";
import type { PayoutSteam } from "./steam-payouts";
import { tradeStatusName } from "./trade-wait";
import { TRADE_ROLLED_BACK, TradeStatus } from "./validator";

interface PayoutEndDeps {
	backend: PayoutBackend;
	logger: Logger;
	/** Hands the withdrawal to staff. */
	release: (orderId: string, reason: string) => Promise<void>;
	steam: PayoutSteam;
}

export class PayoutEnd {
	private readonly deps: PayoutEndDeps;

	constructor(deps: PayoutEndDeps) {
		this.deps = deps;
	}

	/**
	 * The server counts from here: staff hear about a trade that never ends. One
	 * that Steam holds has an end date of its own and does not count.
	 */
	async reportAccepted(
		{ accepted, orderId }: OpenPayout,
		tradeOfferId: string,
		held: boolean
	): Promise<void> {
		if (accepted === held) {
			await this.deps.backend.acceptedPayout({ held, orderId, tradeOfferId });
		}
	}

	async settleTrade(payout: OpenPayout, tradeOfferId: string): Promise<void> {
		const { orderId } = payout;
		const { status, tradeId } = await this.deps.steam
			.sentExchange(tradeOfferId)
			.catch(async (error: unknown) => {
				// Accepted, and Steam shows no trade: that can also stay so.
				await this.reportAccepted(payout, tradeOfferId, false);
				throw error;
			});
		if (status === TradeStatus.Complete) {
			await this.deps.backend.settlePayout({
				orderId,
				result: "delivered",
				tradeId,
				tradeOfferId,
				tradeStatus: status,
			});
			audit(this.deps.logger, "payout.delivered", {
				orderId,
				tradeId,
				tradeOfferId,
			});
			return;
		}
		if (TRADE_ROLLED_BACK.has(status)) {
			this.deps.logger.warn(
				{ orderId, tradeStatus: tradeStatusName(status) },
				"withdrawal trade failed"
			);
			await this.deps.release(orderId, "TRADE_FAILED");
			return;
		}
		await this.reportAccepted(
			payout,
			tradeOfferId,
			status === TradeStatus.InEscrow
		);
	}
}
