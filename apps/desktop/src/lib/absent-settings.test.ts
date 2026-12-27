/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { createAbsentSettings } from "./absent-settings";

function memory() {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			kept.set(key, value);
		},
	};
}

describe("settings this launcher does not show", () => {
	test("a row that comes back has its mark again, other pages keep theirs", () => {
		const absent = createAbsentSettings(memory());
		absent.update(["l-a", "s-b"], ["l-a", "s-b"]);
		absent.update(["g-c"], ["g-c"]);
		absent.update(["l-a", "s-b"], ["l-a"]);
		expect([...absent.list()].sort()).toEqual(["g-c", "l-a"]);
	});

	test("the list outlives the window and tells only of changes", () => {
		const storage = memory();
		const absent = createAbsentSettings(storage);
		let told = 0;
		absent.subscribe(() => {
			told += 1;
		});
		absent.update(["l-a"], ["l-a"]);
		const before = absent.list();
		absent.update(["l-a"], ["l-a"]);
		expect(told).toBe(1);
		expect(absent.list()).toBe(before);
		expect(createAbsentSettings(storage).list()).toEqual(["l-a"]);
	});

	test("blocked storage still holds the list in this window", () => {
		const absent = createAbsentSettings({
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("blocked");
			},
		});
		absent.update(["l-a"], ["l-a"]);
		expect(absent.list()).toEqual(["l-a"]);
	});
});
