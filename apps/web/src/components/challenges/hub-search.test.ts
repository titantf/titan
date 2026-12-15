/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { searchHub, setCount, setSearchText } from "./hub-search";
import type { Hub, HubCategory, HubChallenge, HubSet } from "./types";

const challenge = (name: string, locked = false): HubChallenge => ({
	description: null,
	id: name,
	locked,
	name: locked ? null : name,
	owned: false,
	pinned: false,
	points: 1,
	progress: 0,
	rewards: [],
	status: null,
	unlockAt: "2026-01-01T00:00:00.000Z",
});

const set = (
	id: string,
	name: string,
	buckets: HubSet["buckets"],
	challenges: HubChallenge[] = []
): HubSet => ({
	bonusAvailable: null,
	bonusMine: null,
	buckets,
	categoryId: "c",
	challenges,
	description: "",
	expired: false,
	expiresAt: null,
	hasCode: false,
	host: null,
	id,
	lockedBy: [],
	name,
	plusMonths: 0,
	progressPercent: 0,
	rewards: [],
});

const category = (id: string, name: string, sets: HubSet[]): HubCategory => ({
	banner: "",
	description: "",
	id,
	name,
	sets,
});

const hub = (): Hub => ({
	activeCount: 0,
	activeLimit: 10,
	activeWarning: 8,
	categories: [
		category("halloween", "Halloween", [
			set("pumpkin", "Pumpkin Patch", ["available"], [challenge("Medic Rush")]),
			set("ghost", "Ghost Hunt", ["active"], [challenge("Secret", true)]),
		]),
		category("mvm", "Mann vs Machine", [
			set("tank", "Tank Buster", ["available", "completed"]),
		]),
	],
	now: "2026-01-01T00:00:00.000Z",
});

describe("searchHub", () => {
	test("keeps every set without a query", () => {
		expect(setCount(searchHub(hub(), ""), "leaderboard")).toBe(3);
	});

	test("matches set names, any order and case", () => {
		const shown = searchHub(hub(), "BUSTER tank");
		expect(shown.categories.flatMap((c) => c.sets.map((s) => s.id))).toEqual([
			"tank",
		]);
	});

	test("matches through the category name", () => {
		const shown = searchHub(hub(), "hallo");
		expect(setCount(shown, "leaderboard")).toBe(2);
		expect(setCount(shown, "available")).toBe(1);
		expect(setCount(shown, "active")).toBe(1);
	});

	test("matches unlocked challenge names but not locked ones", () => {
		expect(setCount(searchHub(hub(), "medic"), "leaderboard")).toBe(1);
		expect(setCount(searchHub(hub(), "secret"), "leaderboard")).toBe(0);
	});

	test("counts the sets of one tab", () => {
		const shown = searchHub(hub(), "tank");
		expect(setCount(shown, "completed")).toBe(1);
		expect(setCount(shown, "expired")).toBe(0);
	});

	test("reads the host name", () => {
		const base = hub();
		const first = base.categories[0]?.sets[0];
		if (!(first && base.categories[0])) {
			throw new Error("fixture");
		}
		first.host = {
			avatar: "",
			name: "Gaben",
			nameColor: "",
			steamId: "1",
			userId: "u",
		};
		expect(setSearchText(base.categories[0], first)).toContain("Gaben");
		expect(setCount(searchHub(base, "gaben"), "leaderboard")).toBe(1);
	});
});
