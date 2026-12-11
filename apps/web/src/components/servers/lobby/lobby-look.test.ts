import { describe, expect, test } from "bun:test";

import { TF_CLASSES } from "@/lib/class-avatar";

import { player } from "../server-fixtures";
import {
	livePick,
	lobbyLook,
	lobbyModels,
	parseSavedLooks,
	STOCK_MODEL_DIR,
	savePick,
	stepClass,
} from "./lobby-look";

describe("saved picks", () => {
	test("one entry per player; broken entries are dropped", () => {
		const raw = JSON.stringify({
			a: { class: "medic", team: "blu" },
			b: { class: "wizard", team: "red" },
			c: { class: "spy", team: "green" },
			d: "soldier",
		});
		expect(parseSavedLooks(raw)).toEqual({
			a: { class: "medic", team: "blu" },
		});
	});

	test("nothing stored, bad JSON or an array: no picks", () => {
		expect(parseSavedLooks(null)).toEqual({});
		expect(parseSavedLooks("{nope")).toEqual({});
		expect(parseSavedLooks("[1,2]")).toEqual({});
	});

	test("saving keeps the other players' picks", () => {
		const first = savePick(null, "a", { class: "pyro", team: "red" });
		const both = savePick(first, "b", { class: "spy", team: "blu" });
		expect(parseSavedLooks(both)).toEqual({
			a: { class: "pyro", team: "red" },
			b: { class: "spy", team: "blu" },
		});
	});
});

describe("the look", () => {
	const saved = { class: "medic", team: "blu" } as const;

	test("what you play right now wins, then your pick, then the stock class", () => {
		const live = livePick(player("me", { className: "heavy", team: "red" }));
		expect(lobbyLook({ fallback: "spy", live, saved })).toEqual({
			class: "heavy",
			items: [],
			team: "red",
		});
		expect(lobbyLook({ fallback: "spy", live: null, saved })).toEqual({
			class: "medic",
			items: [],
			team: "blu",
		});
		expect(lobbyLook({ fallback: "spy", live: null, saved: null })).toEqual({
			class: "spy",
			items: [],
			team: "red",
		});
	});

	test("a spectator or an unknown class is not a live look", () => {
		expect(livePick(player("me", { team: "spectator" }))).toBeNull();
		expect(livePick(player("me", { className: "" }))).toBeNull();
		expect(livePick(null)).toBeNull();
	});

	test("no cosmetics until the worn look API exists", () => {
		expect(
			lobbyLook({ fallback: "scout", live: null, saved: null }).items
		).toEqual([]);
	});

	test("the class stepper wraps around the nine classes", () => {
		expect(stepClass("scout", -1)).toBe("spy");
		expect(stepClass("spy", 1)).toBe("scout");
		expect(stepClass("soldier", 1)).toBe("pyro");
	});
});

describe("models", () => {
	test("the stock model of the class, in the team's colours", () => {
		expect(
			lobbyModels({ class: "demoman", items: [], team: "blu" })
		).toMatchObject({
			items: [],
			player: `${STOCK_MODEL_DIR}models__player__demo.glb`,
			team: "blu",
		});
	});

	test("every class names one model file in the stock folder, no manifest file", () => {
		const files = TF_CLASSES.map(
			(tfClass) =>
				lobbyModels({ class: tfClass, items: [], team: "red" })?.player
		);
		expect(files).toHaveLength(9);
		for (const file of files) {
			expect(file?.startsWith(STOCK_MODEL_DIR)).toBe(true);
			expect(file?.endsWith(".glb")).toBe(true);
		}
		expect(new Set(files).size).toBe(9);
	});

	test("worn items the manifest does not know are skipped", () => {
		const models = lobbyModels({
			class: "soldier",
			items: [{ def: 999_999 }],
			team: "red",
		});
		expect(models?.items).toEqual([]);
	});
});
