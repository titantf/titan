import type { ActivityEntry } from "../types";
import { RIVAL_TAG, samplePlayer } from "./sample-guilds";

const iso = (ms: number): string => new Date(ms).toISOString();

/** The sample log, newest first. `state` is the sample HQ state. */
export function sampleActivity(now: number, state: string): ActivityEntry[] {
	const at = (minutes: number) => iso(now - minutes * 60_000);
	if (state === "new") {
		return [
			{ at: at(60), id: "a2", kind: "joined", player: samplePlayer(2) },
			{ at: at(120), id: "a1", kind: "joined", player: samplePlayer(1) },
		];
	}
	const log: ActivityEntry[] = [
		{
			amount: 40,
			at: at(12),
			contract: "Hold the Line",
			id: "a1",
			kind: "added",
			player: samplePlayer(1),
			unit: "rounds won",
		},
		{
			at: at(47),
			contract: "Squad Hours",
			id: "a2",
			kind: "medal",
			medal: "silver",
		},
		{
			ahead: state !== "bad",
			at: at(95),
			id: "a3",
			kind: "rival",
			rival: RIVAL_TAG,
		},
		{
			amount: 52_100,
			at: at(180),
			contract: "Heavy Hitters",
			id: "a4",
			kind: "added",
			player: samplePlayer(7),
			unit: "damage",
		},
		{ at: at(9 * 60), id: "a5", kind: "joined", player: samplePlayer(22) },
		{
			at: at(26 * 60),
			contract: "Hold the Line",
			id: "a6",
			kind: "medal",
			medal: "bronze",
		},
		{
			at: at(49 * 60),
			contract: "Squad Hours",
			id: "a7",
			kind: "picked",
			player: samplePlayer(3),
		},
	];
	if (state === "gold") {
		log.unshift({
			at: at(4),
			contract: "Hold the Line",
			id: "a0",
			kind: "medal",
			medal: "gold",
		});
	}
	// Drop what did not happen in this state.
	const skip: Record<string, string[]> = {
		bad: ["a2", "a6"],
		officer: ["a2", "a7"],
	};
	return log.filter((entry) => !skip[state]?.includes(entry.id));
}
