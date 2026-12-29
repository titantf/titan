/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { keepLoaded } from "./keep-loaded";

describe("keepLoaded", () => {
	test("loads once, also for uses at the same moment", async () => {
		let loads = 0;
		const get = keepLoaded(() => {
			loads += 1;
			return Promise.resolve(loads);
		});
		expect(await Promise.all([get(), get()])).toEqual([1, 1]);
		expect(await get()).toBe(1);
	});

	test("asks again after a load that failed", async () => {
		let loads = 0;
		const get = keepLoaded(() => {
			loads += 1;
			return loads === 1
				? Promise.reject(new Error("offline"))
				: Promise.resolve("there");
		});
		await expect(get()).rejects.toThrow("offline");
		expect(await get()).toBe("there");
		expect(loads).toBe(2);
	});
});
