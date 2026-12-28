/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { addressList } from "./address-memory";

/** A browser's storage. */
function storage() {
	const texts = new Map<string, string>();
	return {
		getItem: (key: string) => texts.get(key) ?? null,
		setItem: (key: string, text: string) => {
			texts.set(key, text);
		},
	};
}

const RUNS = addressList(
	"runs",
	{ map: "", mission: "", sort: "" },
	["q"],
	["mission", "sort=fastest"]
);

describe("choices that are for one visit (#4341)", () => {
	test("one value of a param: the others are saved", () => {
		const store = storage();
		RUNS.save({ map: "mvm_decoy", mission: "x", sort: "fastest" }, store);
		expect(RUNS.read(store)).toEqual({ map: "mvm_decoy" });
		RUNS.save({ sort: "stars" }, store);
		RUNS.save({ sort: "fastest" }, store);
		expect(RUNS.read(store)).toEqual({ map: "mvm_decoy", sort: "stars" });
	});

	test("one that a browser saved before is not read", () => {
		const store = storage();
		store.setItem("titan.list.runs", JSON.stringify({ sort: "fastest" }));
		expect(RUNS.read(store)).toEqual({});
	});

	test("a link still says it", () => {
		const link = new URLSearchParams("mission=x&sort=fastest");
		expect(RUNS.fromLink(link)).toEqual({ mission: "x", sort: "fastest" });
	});
});
