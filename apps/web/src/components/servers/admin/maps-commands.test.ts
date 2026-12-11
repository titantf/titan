// Maps and commands managers of the staff console: the pure parts (what the
// commands list shows for a search, the toast after a paste).
import { describe, expect, test } from "bun:test";

import type { CommandItem } from "../types";
import { bulkAddMessage } from "./bulk-add-message";
import {
	commandCategories,
	commandSortOf,
	findCommand,
	groupCommands,
	searchCommands,
} from "./commands-model";
import { librarySortOf, sortMaps } from "./map-library-sort";
import {
	emptyRequestsCopy,
	requestSortOf,
	statusOf,
	typeOf,
	typeParam,
} from "./map-request-filters";

const command = (
	id: string,
	name: string,
	category: string,
	alias = "",
	description = ""
): CommandItem => ({ alias, category, command: name, description, id });

const ITEMS = [
	command("1", "!rtv", "Voting", "!rockthevote", "Vote to change the map"),
	command("2", "!rank", "Profile", "!pos, !level", "Show your rank"),
	command("3", "!nominate", "Voting", "", "Nominate a map for the next vote"),
	command("4", "!inbox", "Profile"),
];

describe("commands manager", () => {
	test("search looks in the command, the alias and the description, any case", () => {
		expect(searchCommands(ITEMS, "").length).toBe(4);
		expect(searchCommands(ITEMS, "  RANK ").map((c) => c.id)).toEqual(["2"]);
		expect(searchCommands(ITEMS, "rockthe").map((c) => c.id)).toEqual(["1"]);
		expect(searchCommands(ITEMS, "map").map((c) => c.id)).toEqual(["1", "3"]);
		expect(searchCommands(ITEMS, "nothing")).toEqual([]);
	});

	test("categories A to Z; groups keep every command, sorted", () => {
		expect(commandCategories(ITEMS)).toEqual(["Profile", "Voting"]);
		expect(
			groupCommands(ITEMS).map((g) => [
				g.category,
				g.items.map((c) => c.command),
			])
		).toEqual([
			["Profile", ["!inbox", "!rank"]],
			["Voting", ["!nominate", "!rtv"]],
		]);
		// The input list is not reordered.
		expect(ITEMS.map((c) => c.id)).toEqual(["1", "2", "3", "4"]);
	});

	test("recently added: newest id first inside each category, categories still A to Z", () => {
		// ObjectIds start with the creation time: a larger id is a newer command.
		const items = [
			command("65a000000000000000000001", "!rtv", "Voting"),
			command("65b000000000000000000002", "!rank", "Profile"),
			command("65c000000000000000000003", "!nominate", "Voting"),
			command("65d000000000000000000004", "!zoom", "Voting"),
		];
		expect(
			groupCommands(items, "recent").map((g) => [
				g.category,
				g.items.map((c) => c.command),
			])
		).toEqual([
			["Profile", ["!rank"]],
			["Voting", ["!zoom", "!nominate", "!rtv"]],
		]);
		expect(
			groupCommands(items, "name")[1]?.items.map((c) => c.command)
		).toEqual(["!nominate", "!rtv", "!zoom"]);
		expect([
			commandSortOf("recent"),
			commandSortOf("x"),
			commandSortOf(""),
		]).toEqual(["recent", "name", "name"]);
	});

	test("a taken name is found whatever its case, except the command being edited", () => {
		expect(findCommand(ITEMS, " !RTV ")?.id).toBe("1");
		expect(findCommand(ITEMS, "!rtv", "1")).toBeUndefined();
		expect(findCommand(ITEMS, "!new")).toBeUndefined();
	});
});

describe("map library order", () => {
	const map = (id: string, name: string, addedAt: string) => ({
		addedAt,
		id,
		map: name,
		thumbnailUrl: "",
	});
	const MAPS = [
		map("1", "mvm_coaltown", "2026-03-01T00:00:00.000Z"),
		map("2", "cp_dustbowl", "2026-05-01T00:00:00.000Z"),
		map("3", "mvm_bigrock", "2026-05-01T00:00:00.000Z"),
		map("4", "koth_harvest_final", "2025-12-24T00:00:00.000Z"),
	];
	const names = (sort: "newest" | "oldest" | "name") =>
		sortMaps(MAPS, sort).map((m) => m.map);

	test("newest, oldest and by name; one paste stays in name order", () => {
		expect(names("newest")).toEqual([
			"cp_dustbowl",
			"mvm_bigrock",
			"mvm_coaltown",
			"koth_harvest_final",
		]);
		expect(names("oldest")).toEqual([
			"koth_harvest_final",
			"mvm_coaltown",
			"cp_dustbowl",
			"mvm_bigrock",
		]);
		expect(names("name")).toEqual([
			"cp_dustbowl",
			"koth_harvest_final",
			"mvm_bigrock",
			"mvm_coaltown",
		]);
		// A sorted copy: the list from the query is left alone.
		expect(MAPS.map((m) => m.id)).toEqual(["1", "2", "3", "4"]);
	});

	test("the address bar value", () => {
		expect(["oldest", "name", "newest", "x", ""].map(librarySortOf)).toEqual([
			"oldest",
			"name",
			"newest",
			"newest",
			"newest",
		]);
	});
});

describe("map request filters", () => {
	test("address bar values fall back to the open queue, all types, newest first", () => {
		expect([statusOf("done"), statusOf("all"), statusOf("x")]).toEqual([
			"done",
			"all",
			"open",
		]);
		expect([typeOf("removal"), typeOf("x"), typeOf("toString")]).toEqual([
			"removal",
			"all",
			"all",
		]);
		expect([requestSortOf("oldest"), requestSortOf("x")]).toEqual([
			"oldest",
			"newest",
		]);
	});

	test("the type sent to the API is the stored name", () => {
		expect(typeParam("all")).toBeUndefined();
		expect(typeParam("addition")).toBe("Map Addition");
		expect(typeParam("update")).toBe("Map Update");
		expect(typeParam("removal")).toBe("Map Removal");
	});

	test("the empty state says which filter left nothing", () => {
		expect(emptyRequestsCopy("open", "all", "").title).toBe("No open requests");
		expect(emptyRequestsCopy("open", "removal", "").title).toBe(
			"No open removal requests"
		);
		expect(emptyRequestsCopy("rejected", "all", "").title).toBe(
			"No rejected requests"
		);
		expect(emptyRequestsCopy("all", "all", "").title).toBe(
			"No map requests yet"
		);
		expect(emptyRequestsCopy("all", "update", "").title).toBe(
			"No update requests"
		);
		expect(emptyRequestsCopy("done", "all", "mvm_x").title).toBe(
			'No requests match "mvm_x"'
		);
	});
});

describe("toast after a paste", () => {
	test("says how many were added and how many were skipped", () => {
		expect(bulkAddMessage({ inserted: 3, skipped: 2 }, "map", "library")).toBe(
			"Added 3 maps. 2 skipped, already in the library."
		);
		expect(bulkAddMessage({ inserted: 1, skipped: 0 }, "command", "list")).toBe(
			"Added 1 command."
		);
		expect(bulkAddMessage({ inserted: 0, skipped: 4 }, "map", "library")).toBe(
			"No maps added. 4 skipped, already in the library."
		);
	});
});
