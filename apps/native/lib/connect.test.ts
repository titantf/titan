/// <reference types="bun" />
// native-server-connect-silent-fail: no steam:// handler → a fallback, not
// a swallowed rejection.
import { describe, expect, test } from "bun:test";

import { connectAddress, connectFallbackMessage, tryConnect } from "./connect";

const URL = "steam://connect/203.0.113.7:27015";

describe("tryConnect", () => {
	test("opens Steam when a handler exists", async () => {
		const opened: string[] = [];
		const outcome = await tryConnect(URL, {
			canOpen: () => Promise.resolve(true),
			open: (u) => {
				opened.push(u);
				return Promise.resolve();
			},
		});
		expect(outcome).toBe("opened");
		expect(opened).toEqual([URL]);
	});

	test("falls back without a handler (most phones)", async () => {
		let opened = false;
		const outcome = await tryConnect(URL, {
			canOpen: () => Promise.resolve(false),
			open: () => {
				opened = true;
				return Promise.resolve();
			},
		});
		expect(outcome).toBe("fallback");
		expect(opened).toBe(false);
	});

	test("falls back when opening fails", async () => {
		expect(
			await tryConnect(URL, {
				canOpen: () => Promise.resolve(true),
				open: () => Promise.reject(new Error("no activity")),
			})
		).toBe("fallback");
		expect(
			await tryConnect(URL, {
				canOpen: () => Promise.reject(new Error("not declared")),
				open: () => Promise.resolve(),
			})
		).toBe("fallback");
	});
});

describe("connectAddress", () => {
	test("extracts ip:port", () => {
		expect(connectAddress(URL)).toBe("203.0.113.7:27015");
		expect(connectAddress("steam://connect/1.2.3.4:27015/secret")).toBe(
			"1.2.3.4:27015"
		);
		expect(connectAddress("1.2.3.4:27015")).toBe("1.2.3.4:27015");
		expect(connectFallbackMessage("1.2.3.4:27015")).toContain(
			"connect 1.2.3.4:27015"
		);
	});
});
