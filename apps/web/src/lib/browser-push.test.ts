/// <reference types="bun" />

// Which devices can turn browser notifications on (#1532), and when the
// subscription of a browser has to be made again.

import { describe, expect, test } from "bun:test";

import {
	isPhone,
	keyBytes,
	madeWith,
	type PushDevice,
	pushObstacle,
} from "./browser-push";

const device = (
	userAgent: string,
	rest: Partial<PushDevice> = {}
): PushDevice => ({
	hasPush: true,
	maxTouchPoints: 0,
	standalone: false,
	userAgent,
	...rest,
});

const WINDOWS =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
const ANDROID =
	"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36";
const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1";
const MAC =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15";

describe("what a device needs first", () => {
	test("computers and Android can ask right away", () => {
		for (const agent of [WINDOWS, ANDROID, MAC]) {
			expect(pushObstacle(device(agent))).toBeNull();
		}
	});

	test("an iPhone or iPad needs the site on its home screen", () => {
		// Safari has no push there until then.
		expect(pushObstacle(device(IPHONE, { hasPush: false }))).toBe("install");
		expect(
			pushObstacle(device(MAC, { hasPush: false, maxTouchPoints: 5 }))
		).toBe("install");
		expect(pushObstacle(device(IPHONE, { standalone: true }))).toBeNull();
	});

	test("a browser without push says so", () => {
		expect(pushObstacle(device(WINDOWS, { hasPush: false }))).toBe(
			"unsupported"
		);
		expect(
			pushObstacle(device(IPHONE, { hasPush: false, standalone: true }))
		).toBe("unsupported");
	});

	test("phones and tablets are told apart from computers", () => {
		expect(isPhone(device(IPHONE))).toBe(true);
		expect(isPhone(device(ANDROID))).toBe(true);
		expect(isPhone(device(MAC, { maxTouchPoints: 5 }))).toBe(true);
		expect(isPhone(device(MAC))).toBe(false);
		// A Windows laptop with a touch screen.
		expect(isPhone(device(WINDOWS, { maxTouchPoints: 10 }))).toBe(false);
	});
});

describe("the server's key", () => {
	const subscription = (bytes: number[] | null) => ({
		options: {
			applicationServerKey: bytes ? new Uint8Array(bytes).buffer : null,
			userVisibleOnly: true,
		},
	});

	test("reads base64url", () => {
		expect([...keyBytes("-_8")]).toEqual([251, 255]);
	});

	test("a subscription made with another key is made again", () => {
		expect(madeWith(subscription([251, 255]), "-_8")).toBe(true);
		expect(madeWith(subscription([251, 254]), "-_8")).toBe(false);
		expect(madeWith(subscription([251]), "-_8")).toBe(false);
		expect(madeWith(subscription(null), "-_8")).toBe(false);
	});
});
