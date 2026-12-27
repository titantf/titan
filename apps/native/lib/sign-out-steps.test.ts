/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	runSignOut,
	type SignOutSteps,
	signOutMessage,
} from "./sign-out-steps";

function steps(overrides: Partial<SignOutSteps> = {}) {
	const calls: string[] = [];
	const step = (name: string) => (): Promise<never> | Promise<void> => {
		calls.push(name);
		return Promise.resolve();
	};
	const all: SignOutSteps = {
		clearCache: step("clearCache"),
		clearDeviceNotifications: step("clearDeviceNotifications"),
		deleteRemoteToken: () => {
			calls.push("deleteRemoteToken");
			return Promise.resolve("deleted");
		},
		disableOsPush: step("disableOsPush"),
		endSession: step("endSession"),
		...overrides,
	};
	return { all, calls };
}

describe("sign-out", () => {
	test("deletes the token first and clears the old account's notifications", async () => {
		const { all, calls } = steps();
		await runSignOut(all);
		expect(calls).toEqual([
			"deleteRemoteToken",
			"clearDeviceNotifications",
			"endSession",
			"clearCache",
		]);
	});

	test("a failed DELETE stops OS delivery instead of leaving the device subscribed", async () => {
		const { all, calls } = steps({
			deleteRemoteToken: () => Promise.reject(new Error("offline")),
		});
		await runSignOut(all);
		expect(calls).toEqual([
			"disableOsPush",
			"clearDeviceNotifications",
			"endSession",
			"clearCache",
		]);
	});

	test("the cache is cleared even when ending the session fails", async () => {
		const { all, calls } = steps({
			endSession: () => Promise.reject(new Error("offline")),
		});
		await expect(runSignOut(all)).rejects.toThrow("offline");
		expect(calls.at(-1)).toBe("clearCache");
	});

	test("the question names the saved actions that will be lost", () => {
		expect(signOutMessage(0)).not.toContain("saved action");
		expect(signOutMessage(1)).toContain("1 saved action has not");
		expect(signOutMessage(3)).toContain("3 saved actions have not");
	});
});
