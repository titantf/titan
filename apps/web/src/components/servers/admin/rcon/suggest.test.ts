/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type {
	RconCatalog,
	RconContext,
	RconEntry,
} from "@hype/contracts/staff-rcon";

import { applySuggestion, suggestRcon } from "./suggest";

const entry = (name: string, more: Partial<RconEntry> = {}): RconEntry => ({
	args: "",
	defaultValue: null,
	description: "",
	missing: false,
	name,
	source: "tf2",
	values: [],
	...more,
});

const CATALOG: RconCatalog = {
	entries: [
		entry("status", { description: "Map and players" }),
		entry("changelevel", { args: "<map>", description: "Changes the map" }),
		entry("sm_kick", { args: "<player> [reason]", source: "sourcemod" }),
		entry("sm_cvar", { args: "<cvar> [value]", source: "sourcemod" }),
		entry("sm_move", { args: "<target> <2 spec|3 blu|4 red>" }),
		entry("sm plugins list", { source: "sourcemod" }),
		entry("sm plugins reload", { args: "<plugin>", source: "sourcemod" }),
		entry("sv_cheats", { defaultValue: "0", values: ["0", "1"] }),
		entry("mp_timelimit", { defaultValue: "30", values: ["0", "30", "45"] }),
		entry("titan_kickback", { missing: true, source: "titan" }),
	],
	maps: ["cp_badlands", "pl_badwater", "pl_upward"],
};
const CONTEXT: RconContext = {
	players: [
		{ name: "Ann; Bee", steam3: "[U:1:11]" },
		{ name: "bot", steam3: "" },
	],
	recent: ["sm_kick meanie", "status", "say hello; status"],
};

const at = (line: string, caret = line.length) =>
	suggestRcon(line, caret, CATALOG, CONTEXT);
const labels = (line: string, caret?: number) =>
	at(line, caret).items.map((item) => item.label);
/** The line after the suggestion with this label is taken. */
const take = (line: string, label: string, caret = line.length) => {
	const item = at(line, caret).items.find((row) => row.label === label);
	if (!item) {
		throw new Error(`${label} is not suggested for ${line}`);
	}
	return applySuggestion(line, item);
};

describe("names", () => {
	test("an empty box lists what was run before", () => {
		expect(labels("")).toEqual(CONTEXT.recent);
	});

	test("recent lines come first, then names that start with the letters", () => {
		expect(labels("sm_")).toEqual([
			"sm_kick meanie",
			"sm_cvar",
			"sm_kick",
			"sm_move",
		]);
	});

	test("a part of the name or of its description finds it too", () => {
		expect(labels("cheats")).toEqual(["sv_cheats"]);
		expect(labels("players")).toEqual(["status"]);
	});

	test("a command the server does not have is last and says so", () => {
		const { items } = at("kick");
		expect(items.at(-1)?.label).toBe("titan_kickback");
		expect(items.at(-1)?.missing).toBe(true);
	});

	test("names with spaces complete word by word", () => {
		expect(labels("sm pl")).toEqual(["sm plugins list", "sm plugins reload"]);
		expect(labels("sm plugins ")).toEqual([
			"sm plugins list",
			"sm plugins reload",
		]);
	});

	test("each command of a line completes on its own", () => {
		expect(take("status; chan", "changelevel").line).toBe(
			"status; changelevel "
		);
		expect(labels('say "a; chan')).toEqual([]);
	});

	test("a word in the middle is replaced, what follows stays", () => {
		expect(take("sm_ki bob", "sm_kick", 4)).toEqual({
			caret: 8,
			line: "sm_kick bob",
		});
	});

	test("disruptive commands are marked", () => {
		expect(at("changel").items[0]?.warns).toBe(true);
		expect(at("statu").items.at(-1)?.warns).toBe(false);
	});
});

describe("arguments", () => {
	test("maps", () => {
		expect(labels("changelevel ")).toEqual(CATALOG.maps);
		expect(labels("changelevel bad")).toEqual(["cp_badlands", "pl_badwater"]);
		expect(take("changelevel up", "pl_upward").line).toBe(
			"changelevel pl_upward"
		);
	});

	test("players go in by Steam id, a bot by its name, then the groups", () => {
		expect(take("sm_kick an", "Ann; Bee").line).toBe('sm_kick "#[U:1:11]" ');
		expect(take("sm_kick ", "bot").line).toBe('sm_kick "bot" ');
		expect(labels("sm_kick @r")).toEqual(["@red"]);
	});

	test("a quoted word is replaced with both of its quotes", () => {
		expect(take('sm_kick "bo" rude', "bot", 11).line).toBe(
			'sm_kick "bot" rude'
		);
	});

	test("the usage follows the caret", () => {
		expect(at("sm_kick bob ru").usage).toMatchObject({
			args: ["<player>", "[reason]"],
			at: 1,
			name: "sm_kick",
		});
		expect(at("status").usage).toBeNull();
	});

	test("a setting lists its default and its other values", () => {
		expect(
			at("sv_cheats ").items.map(({ label, note, tag }) => [label, note, tag])
		).toEqual([
			["0", "Off", "Default"],
			["1", "On", ""],
		]);
		expect(labels("mp_timelimit ")).toEqual(["30", "0", "45"]);
	});

	test("sm_cvar takes a setting, then a value for it", () => {
		expect(labels("sm_cvar ")).toEqual(["sv_cheats", "mp_timelimit"]);
		expect(labels("sm_cvar mp_timelimit 4")).toEqual(["45"]);
	});

	test("numbered choices put in the number", () => {
		expect(take("sm_move @me ", "3").line).toBe("sm_move @me 3");
	});
});

describe("secrets", () => {
	test("an earlier line with a secret is never suggested", () => {
		const context = {
			...CONTEXT,
			recent: ["rcon_password hunter2", 'sm_cvar sv_password "x"', "status"],
		};
		for (const line of ["", "rcon", "sm_cvar", "hunter", "pass"]) {
			const found = suggestRcon(line, line.length, CATALOG, context);
			expect(JSON.stringify(found.items)).not.toContain("hunter2");
			expect(JSON.stringify(found.items)).not.toContain("password");
		}
	});
});
