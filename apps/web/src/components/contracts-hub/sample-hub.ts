// Made-up hub data for the preview page. Everything hangs off `now`, so the
// server render and the browser draw the same board.
import { DAY, HOUR, MINUTE } from "@hype/contracts/contract-time";
import {
	BOARD_STATES,
	type BoardState,
	offer,
	sampleBoard,
} from "./sample-board";
import { finished, jobs, sideAndClass } from "./sample-contracts";
import { BLANK, gems, PAYLOAD, resetTaskIds, task, xp } from "./sample-parts";
import type { ContractsHub, HubContract } from "./types";

export type SampleState =
	"busy" | "empty" | "signed-out" | "loading" | BoardState;

const isBoardState = (state: SampleState): state is BoardState =>
	(BOARD_STATES as readonly string[]).includes(state);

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

/**
 * The Smissmas challenge pack, as the server sends it (one card, its five
 * challenges are the tasks, a year of Titan Plus once all five are done).
 * `started`: false for a player with no progress yet (it runs either way).
 */
function smissmasPack(
	at: (offset: number) => string,
	started: boolean
): HubContract {
	const p = (value: number) => (started ? value : 0);
	const tasks = [
		task("kill", p(640), 1500, null, "Get 1,500 kills on Titan servers."),
		task("heal", p(9800), 25_000, null, "Heal 25,000 health for your team."),
		task("play_time", p(510), 1200, null, "Play 20 hours on Titan servers."),
		task("win_round", p(50), 50, null, "Win 50 rounds."),
		task("assist", p(120), 300, null, "Get 300 assists."),
	];
	return {
		...BLANK,
		deadline: at(19 * DAY),
		description:
			"Finish all five contracts before the Smissmas season ends to get 1 year of Titan+.",
		dropFeeCents: null,
		id: "pack-smissmas",
		kind: "challenge",
		name: "Smissmas 2026",
		offerEndsAt: null,
		pack: {
			after: [],
			bonus: {
				completed: tasks.filter((t) => t.progress >= t.goal).length,
				rewards: [{ amount: 12, kind: "plus" }],
				target: tasks.length,
			},
			event: false,
			group: "Smissmas",
			image: null,
			ordered: true,
			steps: tasks.map((t, i) => ({
				detail: "",
				name: t.label,
				preview: null,
				rewards: [{ amount: 250 * (i + 1), kind: "xp" }],
				taskId: t.id,
				unlockAt: null,
			})),
		},
		rewards: [{ amount: 12, kind: "plus" }],
		status: "active",
		tasks,
	};
}

const board = (at: (offset: number) => string): HubContract[] =>
	jobs(at)
		.slice(0, 3)
		.map((job) => offer(job, at, 72));

/** The hub of the sample player at `now` (ms). */
export function sampleHub(now: number, state: SampleState): ContractsHub {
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
			smissmasPack(at, true),
			...finished(at),
		];
	} else if (state === "empty") {
		// Nothing taken yet: the bounty board and the campaign to start.
		contracts = [...board(at), smissmasPack(at, false)];
	} else if (state === "signed-out") {
		contracts = board(at);
	} else if (isBoardState(state)) {
		contracts = sampleBoard(at, state);
	}
	return {
		contracts,
		jobs: { nextRestockAt: new Date(midnight).toISOString() },
		now: at(0),
		places: { max: state === "five" ? 5 : 3, plusMax: 5 },
		quests: { max: 5, nextDropAt: signedIn ? at(100 * MINUTE) : null },
		side: {
			perDay: 6,
			today: state === "busy" ? 2 : Number(isBoardState(state)),
		},
		syncedAt: state === "busy" ? at(-12_000) : null,
		viewer: signedIn
			? { credits: 12_000, name: "Sample Player", userId: "sample" }
			: null,
	};
}
