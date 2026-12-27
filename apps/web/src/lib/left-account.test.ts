/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { holdPage, watchAccount } from "@/lib/left-account";

/** A tab whose API answers `now`; counts its reloads. */
function tab(now: () => Promise<string | null>) {
	const seen = { reloads: 0 };
	const report = watchAccount({
		ask: now,
		leave: () => {
			seen.reloads += 1;
		},
	});
	return { report, seen };
}

describe("a tab that no longer belongs to its account", () => {
	test("loads again after a sign-out in another tab", async () => {
		const { report, seen } = tab(async () => null);
		await report(undefined);
		await report("a");
		await report("a");
		expect(seen.reloads).toBe(0);
		await report(null);
		expect(seen.reloads).toBe(1);
	});

	test("loads again when somebody else signed in", async () => {
		const { report, seen } = tab(async () => "b");
		await report("a");
		await report("b");
		expect(seen.reloads).toBe(1);
	});

	test("stays for a visitor, also when they sign in", async () => {
		const { report, seen } = tab(async () => "a");
		await report(null);
		await report("a");
		expect(seen.reloads).toBe(0);
	});

	test("stays when the API still knows the account, or does not answer", async () => {
		const same = tab(async () => "a");
		await same.report("a");
		await same.report(null);
		expect(same.seen.reloads).toBe(0);
		const down = tab(() => Promise.reject(new Error("down")));
		await down.report("a");
		await down.report(null);
		expect(down.seen.reloads).toBe(0);
	});

	test("stays after its own failed action, not once somebody else signs in", async () => {
		const { report, seen } = tab(async () => "b");
		await report("a");
		holdPage();
		await report(null);
		expect(seen.reloads).toBe(0);
		await report("b");
		expect(seen.reloads).toBe(1);
	});
});
