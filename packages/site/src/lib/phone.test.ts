/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { isAppleMobile, isPhone } from "./phone";

const WINDOWS =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";
const ANDROID =
	"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36";
const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1";
const MAC =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15";
const LINUX =
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36";

const device = (userAgent: string, maxTouchPoints = 0) => ({
	maxTouchPoints,
	userAgent,
});

describe("phones and tablets are told apart from computers", () => {
	test("a phone, and an iPad that asks for desktop pages", () => {
		expect(isPhone(device(IPHONE, 5))).toBe(true);
		expect(isPhone(device(ANDROID, 5))).toBe(true);
		expect(isPhone(device(MAC, 5))).toBe(true);
	});

	test("a computer, also one with a touch screen", () => {
		expect(isPhone(device(MAC))).toBe(false);
		expect(isPhone(device(WINDOWS))).toBe(false);
		expect(isPhone(device(WINDOWS, 10))).toBe(false);
		// A Steam Deck in its desktop mode.
		expect(isPhone(device(LINUX, 10))).toBe(false);
	});

	test("Apple's own are known by name", () => {
		expect(isAppleMobile(device(IPHONE))).toBe(true);
		expect(isAppleMobile(device(ANDROID, 5))).toBe(false);
	});
});
