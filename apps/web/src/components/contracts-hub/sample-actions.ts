// What the server would do to the sample hub: claim, pin, drop, report,
// start a challenge pack, and
// a slice of play so progress, estimates and timers can be tried by hand.
import { displayState, fractionDone } from "./hub-model";
import type { ContractsHub, HubContract } from "./types";

const patch = (
	hub: ContractsHub,
	ids: readonly string[],
	change: (c: HubContract) => HubContract
): ContractsHub => ({
	...hub,
	contracts: hub.contracts.map((c) => (ids.includes(c.id) ? change(c) : c)),
});

/** Ready contracts become claimed. Anything else is left alone. */
export const claim = (
	hub: ContractsHub,
	ids: readonly string[],
	nowIso: string
): ContractsHub =>
	patch(hub, ids, (c) =>
		c.status === "complete"
			? { ...c, claimedAt: nowIso, pinned: false, status: "rewarded" }
			: c
	);

export const pin = (
	hub: ContractsHub,
	id: string,
	pinned: boolean
): ContractsHub => patch(hub, [id], (c) => ({ ...c, pinned }));

/** A dropped pack goes back on offer with its progress (the server keeps it). */
export const drop = (hub: ContractsHub, id: string): ContractsHub =>
	patch(hub, [id], (c) => {
		if (c.status !== "active") {
			return c;
		}
		return c.kind === "challenge"
			? {
					...c,
					deadline: null,
					dropFeeCents: null,
					offerEndsAt: c.deadline,
					status: "offered",
				}
			: { ...c, pinned: false, status: "abandoned" };
	});

/** An offered challenge pack starts running until its end date. */
export const start = (hub: ContractsHub, id: string): ContractsHub =>
	patch(hub, [id], (c) =>
		c.kind === "challenge" && c.status === "offered"
			? {
					...c,
					deadline: c.offerEndsAt,
					dropFeeCents: 0,
					offerEndsAt: null,
					status: "active",
				}
			: c
	);

export const report = (hub: ContractsHub, id: string): ContractsHub =>
	patch(hub, [id], (c) =>
		c.reportedByMe ? c : { ...c, reportedByMe: true, reports: c.reports + 1 }
	);

function advance(c: HubContract, seconds: number, nowIso: string): HubContract {
	const tasks = c.tasks.map((t) =>
		c.mode === "score"
			? t
			: {
					...t,
					progress: Math.min(t.goal, t.progress + Math.ceil(t.goal * 0.15)),
				}
	);
	const next: HubContract = {
		...c,
		lastProgressAt: nowIso,
		playedSeconds: c.playedSeconds === null ? null : c.playedSeconds + seconds,
		score:
			c.mode === "score"
				? Math.min(c.scoreGoal, c.score + Math.ceil(c.scoreGoal * 0.15))
				: c.score,
		tasks,
	};
	if (fractionDone(next) < 1) {
		return next;
	}
	// Quests and challenge packs pay out on their own; contracts wait to be
	// claimed.
	return c.kind === "quest" || c.kind === "challenge"
		? { ...next, claimedAt: nowIso, completedAt: nowIso, status: "rewarded" }
		: { ...next, completedAt: nowIso, status: "complete" };
}

/** `seconds` of play: every running contract moves about 15% further. */
export function play(
	hub: ContractsHub,
	seconds: number,
	nowMs: number
): ContractsHub {
	const nowIso = new Date(nowMs).toISOString();
	return {
		...hub,
		contracts: hub.contracts.map((c) => {
			const state = displayState(c, nowMs);
			return state === "active" || state === "late"
				? advance(c, seconds, nowIso)
				: c;
		}),
		syncedAt: nowIso,
	};
}
