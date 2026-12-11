// Monthly server-cost progress bar (legacy servers.php "Server costs").
import type { ServerCostsResponse } from "@hype/contracts/servers";

import { getServersConfig } from "./discord";
import { startOfMonth } from "./format";
import { sumDonationsSince } from "./integrations";

const MIN_BAR_PERCENT = 5;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Major → minor units (cents), rounded: money on the wire is integer cents. */
export const toMinorUnits = (major: number) => Math.round(major * 100);

/**
 * Donations whose payment date falls in the current (UTC) month, in the
 * goal currency, against `ServersConfig.monthlyGoal` (both in major units).
 * Donations in other currencies are reported separately, not converted.
 */
export async function getServerCosts(
	now = new Date()
): Promise<ServerCostsResponse> {
	const config = await getServersConfig();
	const currency = config.monthlyGoalCurrency.toUpperCase();
	const goal = config.monthlyGoal;
	const { byCurrency } = await sumDonationsSince(startOfMonth(now));
	const raised = round2(byCurrency[currency] ?? 0);
	const percent = goal > 0 ? (raised / goal) * 100 : 0;
	return {
		available: true,
		currency,
		goal,
		goalCents: toMinorUnits(goal),
		otherCurrencies: Object.entries(byCurrency)
			.filter(([code]) => code !== currency)
			.map(([code, amount]) => ({
				amount: round2(amount),
				amountCents: toMinorUnits(amount),
				currency: code,
			}))
			.sort((a, b) => a.currency.localeCompare(b.currency)),
		percent: Math.max(0, percent),
		raised,
		raisedCents: toMinorUnits(raised),
		width: Math.min(100, Math.max(MIN_BAR_PERCENT, percent)),
	};
}
