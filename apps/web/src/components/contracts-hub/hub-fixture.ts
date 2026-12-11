// Test fixture of the hub (bun test only; the app never imports it): a busy
// player and a visitor. Everything hangs off `now`, so the dates are stable.
import { DAY, HOUR, MINUTE } from "@hype/contracts/contract-time";
import { finished, jobs, sideAndClass } from "./hub-fixture-contracts";
import {
	BLANK,
	gems,
	PAYLOAD,
	resetTaskIds,
	task,
	xp,
} from "./hub-fixture-parts";
import type { ContractsHub, HubContract } from "./types";

export type FixtureState = "busy" | "empty" | "signed-out";

function quests(at: (offset: number) => string): HubContract[] {
	const base = { ...BLANK, kind: "quest" as const };
	return [
		{
			...base,
			id: "quest-medics",
			lastProgressAt: at(-50 * MINUTE),
			pinned: true,
			playedSeconds: 2 * 3600,
			reports: 0,
			rewards: [gems(100), xp(2000)],
			startedAt: at(-30 * HOUR),
			tasks: [
				task("kill", 18, 25, {
					self: { classes: ["soldier"] },
					target: { classes: ["medic"] },
				}),
			],
		},
		{
			...base,
			hard: true,
			id: "quest-streak",
			lastProgressAt: at(-3 * HOUR),
			playedSeconds: 5 * 3600,
			reports: 14,
			rewards: [gems(200), xp(4000)],
			startedAt: at(-52 * HOUR),
			tasks: [
				task("kill", 4, 10, {
					...PAYLOAD,
					self: { classes: ["scout"] },
					streak: { kind: "onelife", max: 3 },
				}),
			],
		},
		{
			...base,
			id: "quest-deflect",
			playedSeconds: 20 * 60,
			rewards: [gems(100), xp(2000)],
			startedAt: at(-2 * HOUR),
			tasks: [task("deflect", 0, 15, { self: { classes: ["pyro"] } })],
		},
		{
			...base,
			id: "quest-skeletons",
			lastProgressAt: at(-9 * HOUR),
			reports: 2,
			rewards: [gems(100), xp(2000)],
			startedAt: at(-20 * HOUR),
			tasks: [task("kill_skeleton", 22, 40)],
		},
	];
}

function board(at: (offset: number) => string): HubContract[] {
	const offer = (c: HubContract): HubContract => ({
		...c,
		completedAt: null,
		deadline: null,
		dropFeeCents: null,
		graceEndsAt: null,
		lastProgressAt: null,
		offerEndsAt: at(14 * HOUR),
		pinned: false,
		playedSeconds: null,
		startedAt: null,
		status: "offered",
		tasks: c.tasks.map((t) => ({ ...t, progress: 0 })),
		timeLimitSeconds: 3 * 86_400,
	});
	return jobs(at).slice(0, 3).map(offer);
}

/** The hub of the fixture player at `now` (ms). */
export function fixtureHub(now: number, state: FixtureState): ContractsHub {
	resetTaskIds();
	const at = (offset: number) => new Date(now + offset).toISOString();
	const midnight = Math.floor(now / DAY) * DAY + DAY;
	const signedIn = state !== "signed-out";
	let contracts: HubContract[] = [];
	if (state === "busy") {
		contracts = [
			...jobs(at),
			...sideAndClass(at),
			...quests(at),
			...finished(at),
		];
	} else if (state === "signed-out") {
		contracts = board(at);
	}
	return {
		contracts,
		jobs: { nextRestockAt: new Date(midnight).toISOString() },
		now: at(0),
		quests: { max: 5, nextDropAt: signedIn ? at(100 * MINUTE) : null },
		side: { perDay: 6, today: state === "busy" ? 2 : 0 },
		syncedAt: state === "busy" ? at(-12_000) : null,
		viewer: signedIn
			? { credits: 12_000, name: "Fixture Player", userId: "fixture" }
			: null,
	};
}
