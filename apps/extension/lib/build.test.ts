import { describe, expect, test } from "bun:test";

import {
	ensureUnreadAlarm,
	SIGNED_IN_PERIOD,
	SIGNED_OUT_PERIOD,
	UNREAD_ALARM,
} from "./alarm";
import {
	DEFAULT_FIREFOX_ID,
	geckoSettings,
	resolveSiteOrigin,
} from "./build-config";

const release = { command: "build", mode: "production" };
const dev = { command: "serve", mode: "development" };

describe("resolveSiteOrigin", () => {
	test("production builds require an explicit https origin", () => {
		expect(() => resolveSiteOrigin(undefined, release)).toThrow(
			/WXT_PUBLIC_SITE_URL is required/u
		);
		expect(() => resolveSiteOrigin("  ", release)).toThrow(/required/u);
		expect(() => resolveSiteOrigin("http://localhost:3001", release)).toThrow(
			/must be https/u
		);
		expect(resolveSiteOrigin("https://titan.tf/path", release)).toBe(
			"https://titan.tf"
		);
	});

	test("wxt prepare (postinstall) does not need a release origin", () => {
		expect(resolveSiteOrigin(undefined, { ...release, prepare: true })).toBe(
			"http://localhost:3001"
		);
	});

	test("dev and explicit non-production builds may use the local site", () => {
		expect(resolveSiteOrigin(undefined, dev)).toBe("http://localhost:3001");
		expect(
			resolveSiteOrigin("http://127.0.0.1:4100", {
				command: "build",
				mode: "development",
			})
		).toBe("http://127.0.0.1:4100");
	});
});

describe("geckoSettings", () => {
	test("has a stable id and declares data collection", () => {
		expect(geckoSettings(undefined).gecko).toEqual({
			data_collection_permissions: { required: ["none"] },
			id: DEFAULT_FIREFOX_ID,
		});
		expect(geckoSettings("beta@titan.tf").gecko.id).toBe("beta@titan.tf");
	});
});

function fakeAlarms(initial?: { periodInMinutes?: number }) {
	let alarm = initial;
	const created: { delayInMinutes?: number; periodInMinutes?: number }[] = [];
	return {
		api: {
			create: (
				name: string,
				info: { delayInMinutes?: number; periodInMinutes?: number }
			) => {
				expect(name).toBe(UNREAD_ALARM);
				created.push(info);
				alarm = info;
			},
			get: (name: string) => {
				expect(name).toBe(UNREAD_ALARM);
				return Promise.resolve(alarm);
			},
		},
		created,
	};
}

describe("ensureUnreadAlarm", () => {
	test("a worker restart keeps the existing alarm (no extra fire)", async () => {
		const alarms = fakeAlarms({ periodInMinutes: SIGNED_IN_PERIOD });
		await ensureUnreadAlarm(alarms.api, null);
		await ensureUnreadAlarm(alarms.api, null);
		expect(alarms.created).toEqual([]);
	});

	test("creates the alarm when missing", async () => {
		const alarms = fakeAlarms();
		await ensureUnreadAlarm(alarms.api, null);
		expect(alarms.created).toEqual([
			{ delayInMinutes: SIGNED_IN_PERIOD, periodInMinutes: SIGNED_IN_PERIOD },
		]);
	});

	test("backs off after a 401 and speeds up again once signed in", async () => {
		const alarms = fakeAlarms({ periodInMinutes: SIGNED_IN_PERIOD });
		await ensureUnreadAlarm(alarms.api, false);
		await ensureUnreadAlarm(alarms.api, false);
		expect(alarms.created).toEqual([
			{
				delayInMinutes: SIGNED_OUT_PERIOD,
				periodInMinutes: SIGNED_OUT_PERIOD,
			},
		]);
		await ensureUnreadAlarm(alarms.api, true);
		await ensureUnreadAlarm(alarms.api, true);
		expect(alarms.created).toHaveLength(2);
		expect(alarms.created[1]?.periodInMinutes).toBe(SIGNED_IN_PERIOD);
	});
});
