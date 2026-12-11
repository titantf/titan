import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	BADGE_ALARM,
	REFRESH_BADGE_MESSAGE,
	registerBadgeRefresh,
} from "./background-listeners";

function fakeApi(existing?: { periodInMinutes?: number }) {
	const created: string[] = [];
	const onAlarm: ((alarm: { name: string }) => void)[] = [];
	const onStartup: (() => void)[] = [];
	const onInstalled: (() => void)[] = [];
	const onMessage: ((message: unknown) => void)[] = [];
	const api = {
		alarms: {
			create: (name: string) => created.push(name),
			get: () => Promise.resolve(existing),
			onAlarm: {
				addListener: (fn: (a: { name: string }) => void) => onAlarm.push(fn),
			},
		},
		runtime: {
			onInstalled: { addListener: (fn: () => void) => onInstalled.push(fn) },
			onMessage: {
				addListener: (fn: (m: unknown) => void) => onMessage.push(fn),
			},
			onStartup: { addListener: (fn: () => void) => onStartup.push(fn) },
		},
	};
	return { api, created, onAlarm, onInstalled, onMessage, onStartup };
}

test("background refreshes the badge on its alarm, startup, install and the popup's message only", async () => {
	const f = fakeApi();
	let refreshes = 0;
	await registerBadgeRefresh(f.api, () => {
		refreshes += 1;
	});
	expect(f.created).toEqual([BADGE_ALARM]);
	expect([
		f.onAlarm.length,
		f.onStartup.length,
		f.onInstalled.length,
		f.onMessage.length,
	]).toEqual([1, 1, 1, 1]);
	for (const fn of f.onAlarm) {
		fn({ name: "other" });
	}
	for (const fn of f.onMessage) {
		fn("other");
	}
	expect(refreshes).toBe(0);
	for (const fn of [
		...f.onAlarm.map((g) => () => g({ name: BADGE_ALARM })),
		...f.onMessage.map((g) => () => g(REFRESH_BADGE_MESSAGE)),
		...f.onStartup,
		...f.onInstalled,
	]) {
		fn();
	}
	expect(refreshes).toBe(4);
});

test("a worker restart keeps the existing alarm (no re-create)", async () => {
	const f = fakeApi({ periodInMinutes: 1 });
	await registerBadgeRefresh(f.api, () => undefined);
	expect(f.created).toEqual([]);
});

test("the background script delegates to registerBadgeRefresh", () => {
	const source = readFileSync(
		new URL("../entrypoints/background.ts", import.meta.url),
		"utf8"
	);
	expect(source).toContain("registerBadgeRefresh(browser");
	// The popup is the message's sender.
	const popup = readFileSync(
		new URL("../entrypoints/popup/app.tsx", import.meta.url),
		"utf8"
	);
	expect(popup).toContain(`sendMessage("${REFRESH_BADGE_MESSAGE}")`);
});
