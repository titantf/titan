import { describe, expect, test } from "bun:test";

import { doableQuest, neverCounts, OUTLIVE_TEXT } from "./outlive-quests";

/** A quest as it is stored: its filter can be anything. */
interface StoredQuest {
	description?: string;
	filter: unknown;
	points?: number;
}

const modes = (...any: string[]) => ({ gamemodes: { any }, v: 1 });

describe("outlive quests count only without respawns (titantf/titan#1491)", () => {
	test("a mode with respawns goes, with its team limit", () => {
		const stored: StoredQuest = {
			description: "Outlive Opponents in MvM",
			filter: { ...modes("MvM"), self: { state: "alive", teams: ["red"] } },
			points: 50,
		};
		expect(neverCounts("outlive", stored.filter)).toBe(true);
		expect(doableQuest("outlive", stored)).toEqual({
			description: OUTLIVE_TEXT,
			filter: { self: { state: "alive" }, v: 1 },
			points: 50,
		});
		const teamOnly: StoredQuest = {
			filter: { ...modes("Machine Attacks"), self: { teams: ["red"] } },
		};
		expect(doableQuest("outlive", teamOnly).filter).toEqual({ v: 1 });
	});

	test("a quest without a mode keeps its filter and says where it counts", () => {
		const stored: StoredQuest = {
			description: "Outlive Opponents",
			filter: null,
		};
		expect(neverCounts("outlive", null)).toBe(false);
		expect(doableQuest("outlive", stored)).toEqual({
			description: OUTLIVE_TEXT,
			filter: null,
		});
	});

	test("a mode without respawns and other objectives stay as stored", () => {
		const deathrun = { description: "Deathrun", filter: modes("Deathrun") };
		expect(neverCounts("outlive", deathrun.filter)).toBe(false);
		expect(doableQuest("outlive", deathrun)).toBe(deathrun);
		const kills = { description: "Kills", filter: modes("MvM") };
		expect(neverCounts("kill", kills.filter)).toBe(false);
		expect(doableQuest("kill", kills)).toBe(kills);
	});
});
