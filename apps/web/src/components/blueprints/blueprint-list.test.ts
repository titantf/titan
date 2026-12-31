/// <reference types="bun" />
import { expect, test } from "bun:test";

import { BLUEPRINT_LIST, usableFilters } from "./blueprint-list";

const memory = () => {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			kept.set(key, value);
		},
	};
};

test("the filters are there again after a recipe or a refresh", () => {
	const store = memory();
	BLUEPRINT_LIST.save({ category: "upgrade", quality: "Rare" }, store);
	BLUEPRINT_LIST.save({ onlyReady: true }, store);
	expect(BLUEPRINT_LIST.read(store)).toEqual({
		category: "upgrade",
		onlyReady: true,
		quality: "Rare",
	});
});

test("a kept filter that the page cannot show hides nothing", () => {
	const kept = {
		category: "upgrade",
		onlyReady: true,
		quality: "Rare",
	} as const;
	expect(
		usableFilters(kept, {
			categories: ["upgrade"],
			qualities: ["Rare"],
			signedIn: true,
		})
	).toEqual(kept);
	expect(
		usableFilters(kept, {
			categories: ["tools"],
			qualities: ["Epic"],
			signedIn: false,
		})
	).toEqual({ category: "all", onlyReady: false, quality: "all" });
});
