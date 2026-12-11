// Pure view decisions of the Keys tab (unit-tested in view.test.ts).
import type { KeyOrder, TradebotConfig } from "../types";

/** Statuses that occupy the user's single open order slot. */
export const OPEN_STATUSES: KeyOrder["status"][] = [
	"pending",
	"held",
	"accepted",
];

/** After this long in "accepted", stop promising "less than a minute". */
export const SLOW_AFTER_MS = 10 * 60_000;

/** Whether a new order can be started. */
export type IntakeState = "open" | "paused" | "offline" | "lifetime";

export function intakeState(
	config: TradebotConfig,
	lifetime: boolean
): IntakeState {
	if (lifetime) {
		return "lifetime";
	}
	if (config.mode !== "bot") {
		return "paused";
	}
	if (!config.botOnline) {
		return "offline";
	}
	return "open";
}

/** A custom duration the bot sells: whole months from 1 to `maxMonths`. */
export const monthsValid = (config: TradebotConfig, months: number) =>
	Number.isInteger(months) && months >= 1 && months <= config.maxMonths;

/** Keys a plan saves against paying every month at the monthly price. */
export const planSavings = (
	config: TradebotConfig,
	plan: TradebotConfig["plans"][number]
) => plan.months * config.keysPerMonth - plan.keys;

/** Notice for the last closed order (cancelled / expired / closed by staff). */
export function closedNotice(
	order: KeyOrder
): { message: string; title: string } | null {
	switch (order.status) {
		case "cancelled":
			return {
				message:
					"You cancelled this order. Create a new one whenever you are ready.",
				title: "Your last order was cancelled",
			};
		case "expired":
			return {
				message:
					order.lastDecline?.message ??
					"No valid trade offer was received in time. Create a new order to try again.",
				title: "Your last order has expired",
			};
		case "failed":
			return {
				message:
					order.lastDecline?.message ??
					"Staff closed this order. Contact support if you sent keys.",
				title: "Your last order was closed",
			};
		default:
			return null;
	}
}

export function declineTitle(
	decline: NonNullable<KeyOrder["lastDecline"]>
): string {
	if (decline.kind === "released") {
		return "Your last trade did not complete on Steam";
	}
	if (decline.kind === "held") {
		return "Your offer is on hold for review";
	}
	return "Your last offer was declined";
}

export function processingState(
	order: KeyOrder,
	now: number
): "normal" | "slow" {
	if (order.stuck) {
		return "slow";
	}
	const since = order.acceptedAt ? now - Date.parse(order.acceptedAt) : 0;
	return since > SLOW_AFTER_MS ? "slow" : "normal";
}

/** Order polling: fast while something is about to happen, slow while waiting on staff/Steam. */
export function orderPollInterval(
	order: KeyOrder | null,
	now: number
): number | false {
	if (!(order && OPEN_STATUSES.includes(order.status))) {
		return false;
	}
	if (
		order.status === "held" ||
		(order.status === "accepted" && processingState(order, now) === "slow")
	) {
		return 30_000;
	}
	return 4000;
}
