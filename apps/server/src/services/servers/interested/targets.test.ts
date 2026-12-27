/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { PickTarget } from "@hype/contracts/interested";

import { missionsOf, tipsOf } from "./targets";

const server = (missions: Record<string, string[]>) => ({
	missions: new Map(Object.entries(missions)),
});

describe("the missions a party can pick (#2202)", () => {
	test("one on two servers is listed once", () => {
		expect(
			missionsOf([
				server({ mvm_decoy: ["mvm_decoy", "mvm_decoy_advanced"] }),
				server({ mvm_decoy: ["mvm_decoy_advanced"] }),
			])
		).toEqual([
			{ map: "mvm_decoy", mission: "mvm_decoy" },
			{ map: "mvm_decoy", mission: "mvm_decoy_advanced" },
		]);
	});

	test("a name that fits no key is left out", () => {
		expect(missionsOf([server({ mvm_decoy: ["odd name/1"] })])).toEqual([]);
	});
});

describe("the tips of an empty list (#2202)", () => {
	const item = (key: string, kind: PickTarget["kind"]): PickTarget => ({
		key,
		kind,
		map: "",
		note: "",
		title: key,
	});
	const day = (date: number) => new Date(Date.UTC(2026, 11, date));

	test("one of each kind that has something", () => {
		const items = [
			item("mode:a", "mode"),
			item("mode:b", "mode"),
			item("contract:1", "contract"),
			item("record:a/a", "record"),
		];
		expect(tipsOf(items, day(26))).toEqual([
			"mode:a",
			"contract:1",
			"record:a/a",
		]);
	});

	test("the map changes with the day", () => {
		const items = [item("map:a", "map"), item("map:b", "map")];
		expect(tipsOf(items, day(26))).not.toEqual(tipsOf(items, day(27)));
	});

	test("nothing to pick, no tips", () => {
		expect(tipsOf([], day(26))).toEqual([]);
	});
});
