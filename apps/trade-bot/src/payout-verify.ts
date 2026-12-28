// Withdrawals after their delivery, the same way as the payments
// (./verify-payments): the backend lists the delivered ones due for another look
// (daily, for 30 days), and the bot reports how the trade stands on Steam now.
// When Steam took it back, the backend marks the order and tells staff once.
// Nothing is paid back or sent again here. Also while withdrawals are switched
// off: this only reads.
import type { Logger } from "pino";

import { audit } from "./logger";
import type { DeliveredBackend } from "./payout-backend";
import type { PayoutSteam } from "./steam-payouts";
import { stateName, tradeStatusName } from "./trade-wait";

export interface PayoutVerifyDeps {
	backend: DeliveredBackend;
	isStopped: () => boolean;
	log: Logger;
	steam: Pick<PayoutSteam, "sentExchange" | "sentOffer">;
}

/** Look again at every delivered withdrawal that is due; one trade at a time. */
export async function verifyDelivered(deps: PayoutVerifyDeps): Promise<void> {
	const { backend, log, steam } = deps;
	for (const payout of await backend.deliveredPayouts()) {
		if (deps.isStopped()) {
			return;
		}
		const { tradeOfferId } = payout;
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one trade at a time (Steam rate limits)
			const { status } = await steam.sentExchange(tradeOfferId);
			const offerState = await steam.sentOffer(tradeOfferId).then(
				(offer) => offer.state,
				(error: unknown): undefined => {
					// The trade status alone still catches every rollback.
					log.debug({ ...payout, err: error }, "offer state unavailable");
				}
			);
			const { reversed } = await backend.verifyPayout({
				...payout,
				offerState,
				tradeStatus: status,
			});
			if (reversed) {
				audit(log, "payout.reversed", {
					...payout,
					offerState:
						offerState === undefined ? undefined : stateName(offerState),
					tradeStatus: tradeStatusName(status),
				});
			}
		} catch (error) {
			log.warn({ ...payout, err: error }, "withdrawal not looked at again");
		}
	}
}
