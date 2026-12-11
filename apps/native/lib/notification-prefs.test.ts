/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { NotificationPreferences } from "@hype/contracts/push";
import {
	PUSH_CATEGORIES,
	updateNotificationPreferencesSchema,
} from "@hype/contracts/push";

import {
	CATEGORY_LABELS,
	deviceTimeZone,
	mergePreferences,
} from "./notification-prefs";

const prefs: NotificationPreferences = {
	categories: Object.fromEntries(
		PUSH_CATEGORIES.map((c) => [c, true])
	) as NotificationPreferences["categories"],
	push: true,
	quietHours: { enabled: false, end: 420, start: 1320, timezone: "" },
};

describe("mergePreferences", () => {
	test("applies a partial patch without touching the rest", () => {
		const next = mergePreferences(prefs, {
			categories: { casino: false },
			quietHours: { enabled: true },
		});
		expect(next.categories.casino).toBe(false);
		expect(next.categories.trading).toBe(true);
		expect(next.quietHours).toEqual({
			enabled: true,
			end: 420,
			start: 1320,
			timezone: "",
		});
		expect(next.push).toBe(true);
		expect(prefs.categories.casino).toBe(true);
	});

	test("master switch", () => {
		expect(mergePreferences(prefs, { push: false }).push).toBe(false);
	});
});

describe("contract alignment", () => {
	test("every server category has a label", () => {
		expect(Object.keys(CATEGORY_LABELS).sort()).toEqual(
			[...PUSH_CATEGORIES].sort()
		);
	});

	test("patches the screen sends pass the server schema", () => {
		const tz = deviceTimeZone();
		expect(
			updateNotificationPreferencesSchema.safeParse({
				quietHours: { enabled: true, end: 420, start: 1320, timezone: tz },
			}).success
		).toBe(true);
		expect(
			updateNotificationPreferencesSchema.safeParse({
				categories: { trading: false },
			}).success
		).toBe(true);
	});
});
