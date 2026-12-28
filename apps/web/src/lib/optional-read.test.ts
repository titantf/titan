/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client";
import { optionalRead } from "@/lib/optional-read";

describe("a read the page can do without", () => {
	test("its answer, when there is one", async () => {
		expect(await optionalRead(Promise.resolve([1]))).toEqual([1]);
	});

	test("null when it fails", async () => {
		const down = new ApiError(503, "DATABASE_UNAVAILABLE", "m");
		expect(await optionalRead(Promise.reject(down))).toBeNull();
	});

	test("null when it takes too long", async () => {
		const never = new Promise<string>(() => undefined);
		expect(await optionalRead(never, 5)).toBeNull();
	});
});
