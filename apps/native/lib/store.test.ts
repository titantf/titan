/// <reference types="bun" />
// native-update-notice-no-action: the forced-update notice has a store link.
import { describe, expect, test } from "bun:test";

import { APP_PACKAGE, storeUrlFor } from "./store";

describe("storeUrlFor", () => {
	test("configured listings win", () => {
		const env = {
			android: "https://play.google.com/store/apps/details?id=x",
			ios: "https://apps.apple.com/app/id1",
		};
		expect(storeUrlFor("ios", env)).toBe(env.ios);
		expect(storeUrlFor("android", env)).toBe(env.android);
	});

	test("Android defaults to the package's Play page; iOS and web have none", () => {
		expect(storeUrlFor("android", {})).toBe(
			`https://play.google.com/store/apps/details?id=${APP_PACKAGE}`
		);
		expect(storeUrlFor("ios", { ios: "" })).toBeNull();
		expect(storeUrlFor("web", { android: "x", ios: "y" })).toBeNull();
	});
});
