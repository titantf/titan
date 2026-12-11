// The paste rules the maps and commands managers share between the dialog
// preview (web) and the routes (server).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	COMMAND_LIMITS,
	commandDraftProblem,
	MAP_NAME_RE,
	mapPrefix,
	parseCommandLines,
	parseMapNames,
	pastedLines,
	splitCommandLine,
} from "./staff-maps-commands";

const IMPORT_RE =
	/^import\s+(?<typeOnly>type\s+)?[^;]*?from\s+"(?<spec>[^"]+)";/gmu;

describe("staff-maps-commands entry point", () => {
	test("stays free of zod: only type imports (the web dialogs import it)", () => {
		const source = readFileSync(
			new URL("staff-maps-commands.ts", import.meta.url),
			"utf8"
		);
		const valueImports = [...source.matchAll(IMPORT_RE)]
			.filter((m) => !m[1])
			.map((m) => m[2]);
		expect(valueImports).toEqual([]);
	});
});

describe("map names", () => {
	test("the map name rule", () => {
		for (const ok of [
			"mvm_coaltown",
			"cp_dustbowl",
			"koth_harvest_final.v2",
			"a-b",
		]) {
			expect({ name: ok, valid: MAP_NAME_RE.test(ok) }).toEqual({
				name: ok,
				valid: true,
			});
		}
		for (const bad of [
			"",
			"cp dustbowl",
			"cp/dustbowl",
			"mvm_é",
			"x".repeat(129),
		]) {
			expect({ name: bad, valid: MAP_NAME_RE.test(bad) }).toEqual({
				name: bad,
				valid: false,
			});
		}
	});

	test("a paste: blank lines dropped, invalid lines listed, repeats counted once", () => {
		expect(
			parseMapNames(
				"  mvm_coaltown \r\n\r\nnot a map!\nCP_Dustbowl\nmvm_coaltown\ncp_dustbowl\n"
			)
		).toEqual({
			invalid: ["not a map!"],
			names: ["mvm_coaltown", "CP_Dustbowl"],
			repeated: 2,
		});
		expect(parseMapNames(" \n ")).toEqual({
			invalid: [],
			names: [],
			repeated: 0,
		});
	});

	test("the placeholder prefix", () => {
		expect(mapPrefix("mvm_coaltown")).toBe("MVM");
		expect(mapPrefix("cp_dustbowl")).toBe("CP");
		expect(mapPrefix("tfdb_spacebox")).toBe("TFDB");
		expect(mapPrefix("itemtest")).toBe("MAP");
		expect(mapPrefix("_odd")).toBe("MAP");
		expect(mapPrefix("averylongprefix_map")).toBe("MAP");
	});
});

describe("command lines", () => {
	test("pastedLines trims and drops empty lines", () => {
		expect(pastedLines(" a \r\n\n b\n")).toEqual(["a", "b"]);
	});

	test("one line: four fields, category defaults to Miscellaneous", () => {
		expect(
			splitCommandLine("!rank | !pos, !level | Show your rank | Profile")
		).toEqual({
			alias: "!pos, !level",
			category: "Profile",
			command: "!rank",
			description: "Show your rank",
		});
		expect(splitCommandLine("!inbox")).toEqual({
			alias: "",
			category: "Miscellaneous",
			command: "!inbox",
			description: "",
		});
	});

	test("what makes a draft unreadable", () => {
		const draft = splitCommandLine("!rank||Show your rank|Profile");
		expect(commandDraftProblem(draft)).toBeNull();
		expect(commandDraftProblem({ ...draft, command: "" })).toBe(
			"No command name"
		);
		expect(
			commandDraftProblem({
				...draft,
				category: "x".repeat(COMMAND_LIMITS.category + 1),
			})
		).toBe("The category is longer than 64 characters");
	});

	test("a paste: readable rows with their source lines, repeats and unreadable lines", () => {
		const parsed = parseCommandLines(
			[
				"!rank|!pos|Show your rank|Profile",
				"",
				"|!alias|no command|Misc",
				"!RANK||again|Profile",
				"!inbox",
			].join("\n")
		);
		expect(parsed.rows.map((r) => r.command)).toEqual(["!rank", "!inbox"]);
		expect(parsed.source).toEqual([
			"!rank|!pos|Show your rank|Profile",
			"!inbox",
		]);
		expect(parsed.repeated).toBe(1);
		// Line numbers count the non-empty lines, as the server does.
		expect(parsed.unreadable).toEqual([
			{ line: 2, problem: "No command name", text: "|!alias|no command|Misc" },
		]);
	});
});
