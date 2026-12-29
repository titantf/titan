// What a locked contract still asks for, as the lines of its lock panel: the
// words, how far the player is, and where to go for it. The rules are the
// server's; this only reads what it sent.
import type { LockNeed } from "@hype/contracts/contract-lock";
import { needText } from "@hype/contracts/contract-ranks";

import { viewHref, viewOf } from "@/components/contracts-hub/hub-url";
import type { HubContract } from "@/components/contracts-hub/types";

export interface LockStep {
	/** Null when there is nothing to count (a date, an event to join). */
	count: { have: number; need: number } | null;
	done: boolean;
	/** The page with what counts for it. */
	href: string | null;
	key: string;
	text: string;
}

/** Every contract pays XP; the daily ones are open to every level. */
const LEVEL_HREF = "/contracts/daily";
const MARKET_HREF = "/contracts/market";

function needHref(by: LockNeed["by"]): string {
	if (by === "level") {
		return LEVEL_HREF;
	}
	return by === "job" ? MARKET_HREF : viewHref(viewOf({ tier: [by] }), "elite");
}

const needStep = (need: LockNeed): LockStep => ({
	count: { have: need.have, need: need.need },
	done: need.have >= need.need,
	href: needHref(need.by),
	key: need.by,
	text: needText(need),
});

/** The page of one campaign. */
export const campaignHref = (id: string): string =>
	`/contracts/campaign?set=${encodeURIComponent(id)}`;

/** The campaigns with this name: a requirement that came without an id. */
export const campaignSearchHref = (name: string): string =>
	`/contracts/campaign?show=all&q=${encodeURIComponent(name)}`;

type Locked = Pick<HubContract, "id" | "lockedReason" | "lockNeeds" | "pack">;

function reasonHref({ id, pack }: Locked): string | null {
	if (!pack) {
		return null;
	}
	return pack.event && pack.eventId
		? `/events/${pack.eventId}`
		: campaignHref(id);
}

/** The requirements of a locked contract, never empty. */
export function lockStepsOf(contract: Locked): LockStep[] {
	const { lockedReason, lockNeeds, pack } = contract;
	if (lockNeeds && lockNeeds.length > 0) {
		return lockNeeds.map(needStep);
	}
	if (pack?.after.some((p) => !p.done)) {
		return pack.after.map(({ done, name }) => ({
			count: null,
			done,
			href: campaignSearchHref(name),
			key: name,
			text: `Finish ${name}`,
		}));
	}
	return [
		{
			count: null,
			done: false,
			href: reasonHref(contract),
			key: "reason",
			text: lockedReason ?? "Not open yet",
		},
	];
}

/** The first thing still missing, and how many more come after it. */
export function nextStep(steps: readonly LockStep[]): {
	more: number;
	step: LockStep | null;
} {
	const missing = steps.filter((s) => !s.done);
	return {
		more: Math.max(0, missing.length - 1),
		step: missing[0] ?? steps[0] ?? null,
	};
}
