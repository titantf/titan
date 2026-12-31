/// <reference types="bun" />
import { expect, test } from "bun:test";

import {
	byRoom,
	downWord,
	placeOf,
	playerFacts,
	runLine,
	seatNote,
	serverNameOf,
} from "./servers";
import type { LivePlayer, ServerView } from "./types";

type State = NonNullable<ServerView["state"]>;

const state = (over: Partial<State> = {}): State => ({
	bots: 0,
	connecting: 0,
	currentWave: 0,
	hostname: "MvM",
	locked: false,
	map: "mvm_decoy",
	mapName: "Decoy",
	mission: "",
	missionName: "",
	players: 0,
	slots: 10,
	status: "",
	totalWaves: 0,
	...over,
});
const up = (over: Partial<State> = {}) => ({ live: true, state: state(over) });

test("a server shows the flag and place of its machine, not its region", () => {
	expect(placeOf({ countryId: "hk", region: "Asia" })).toBe("🇭🇰 HK");
	expect(placeOf({ countryId: "VA", region: "US East" })).toBe("🇺🇸 VA");
	expect(placeOf({ countryId: " de ", region: "EU" })).toBe("🇩🇪 DE");
});

test("without a place code it shows the region", () => {
	expect(placeOf({ countryId: "", region: "EU" })).toBe("EU");
	expect(placeOf({ countryId: "127", region: "EU" })).toBe("EU");
});

test("players who are joining take a seat, and the last ones are for Titan+", () => {
	expect(seatNote(up({ connecting: 2, players: 8 }))).toBe("Full");
	expect(seatNote(up({ players: 8, reserved: 2 }))).toBe("Last 2 for Titan+");
	expect(seatNote(up({ connecting: 1, players: 5, reserved: 2 }))).toBe(
		"1 joining"
	);
	expect(seatNote(up({ players: 5 }))).toBe("");
	expect(seatNote({ live: false, state: null })).toBe("");
});

test("a run says its mission, wave and round", () => {
	expect(
		runLine(
			state({
				currentWave: 3,
				mission: "mvm_decoy_expert1",
				missionName: "Expert 1",
				status: "Setup",
				totalWaves: 7,
			})
		)
	).toBe("Expert 1 · Wave 3 / 7 · Setup");
	expect(runLine(state({ missionName: "left over" }))).toBe("");
	expect(runLine(null)).toBe("");
});

test("the list starts with servers that have room, the busiest first", () => {
	const list = {
		empty: up(),
		few: up({ players: 2 }),
		full: up({ players: 10 }),
		locked: up({ locked: true, players: 9 }),
		many: up({ players: 6 }),
		offline: { live: false, state: null },
		plus: up({ players: 9, reserved: 1 }),
	};
	const order = Object.entries(list)
		.sort(([, a], [, b]) => byRoom(a, b))
		.map(([name]) => name);
	expect(order).toEqual([
		"many",
		"few",
		"locked",
		"empty",
		"plus",
		"full",
		"offline",
	]);
});

test("a server that is down keeps its short name", () => {
	const server = { address: "a:1", alias: "titan.tf HK | x1000", state: null };
	expect(serverNameOf(server)).toBe("x1000");
	expect(serverNameOf({ ...server, alias: "" })).toBe("a:1");
});

test("no state is offline only while the status check runs", () => {
	expect(downWord(true)).toBe("offline");
	expect(downWord(undefined)).toBe("offline");
	expect(downWord(false)).toBe("unknown");
});

test("a player's line has the class, the rebirths and Away", () => {
	const player: LivePlayer = {
		avatar: "",
		away: true,
		className: "demoman",
		country: null,
		level: 12,
		name: "Somebody",
		plus: false,
		profileId: null,
		rebirths: 1,
		sessionMinutes: 3,
		steamId: "",
		team: "blu",
	};
	expect(playerFacts(player)).toEqual([
		"BLU",
		"Demoman",
		"Lv 12",
		"1 rebirth",
		"Away",
	]);
	expect(
		playerFacts({ ...player, away: false, className: "", rebirths: 0 })
	).toEqual(["BLU", "Lv 12"]);
});
