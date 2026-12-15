import { describe, expect, test } from "bun:test";

import { bandGiftFriends, daysLeftText, sendTarget } from "./friend-rules";

describe("home band gift links", () => {
	const friend = (name: string, birthdayToday: boolean, canSend: boolean) => ({
		birthdayToday,
		canSend,
		name,
	});

	test("lists today's sendable friends up to the cap and counts the rest", () => {
		const friends = [
			friend("a", true, true),
			friend("b", true, false),
			friend("c", false, true),
			friend("d", true, true),
			friend("e", true, true),
			friend("f", true, true),
		];
		const { shown, more } = bandGiftFriends(friends, 3);
		expect(shown.map((f) => f.name)).toEqual(["a", "d", "e"]);
		expect(more).toBe(1);
	});

	test("nothing more when all fit", () => {
		expect(bandGiftFriends([friend("a", true, true)], 3).more).toBe(0);
		expect(bandGiftFriends([], 3)).toEqual({ more: 0, shown: [] });
	});
});

describe("days left to send a gift", () => {
	test("the last day, one day and several days", () => {
		expect(daysLeftText(0)).toBe("Last day to send a gift");
		expect(daysLeftText(-1)).toBe("Last day to send a gift");
		expect(daysLeftText(1)).toBe("1 day left to send a gift");
		expect(daysLeftText(6)).toBe("6 days left to send a gift");
	});
});

describe("send flow target", () => {
	const pal = (canSend: boolean) => ({ canSend, steamId: "7656" });

	test("compose follows the list: a friend who cannot get a gift is no target", () => {
		expect(sendTarget([pal(true)], "7656", null)).toEqual(pal(true));
		expect(sendTarget([pal(false)], "7656", null)).toBeNull();
		expect(sendTarget([], "7656", null)).toBeNull();
	});

	test("the review keeps its friend while the list already says sent", () => {
		const reviewing = pal(true);
		expect(sendTarget([pal(false)], "7656", reviewing)).toBe(reviewing);
		expect(sendTarget([pal(false)], "other", reviewing)).toBeNull();
	});
});
