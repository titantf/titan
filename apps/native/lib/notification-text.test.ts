/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { notificationMessage } from "./notification-text";

describe("notificationMessage", () => {
	test("a quoted post reads without its Markdown marks", () => {
		expect(
			notificationMessage(
				'Ann replied to your comment: "**Nice**, see [this map](https://titan.tf/forum)"'
			)
		).toBe('Ann replied to your comment: "Nice, see this map"');
	});

	test("also when the text was cut inside a link", () => {
		expect(
			notificationMessage('Ann commented: "look at [this](https://titan.t…"')
		).toBe('Ann commented: "look at this"');
	});

	test("a post with only a picture has no quote", () => {
		expect(notificationMessage('Ann liked your forum comment: ""')).toBe(
			"Ann liked your forum comment"
		);
	});

	test("any other message stays as it is", () => {
		for (const text of [
			"",
			"Your trade offer was accepted.",
			"You got: 2 * 3 keys",
			'Ann rated you: "good" (5 of 5)',
			'Your thread "a *b* c" was removed by a moderator.',
		]) {
			expect(notificationMessage(text)).toBe(text);
		}
	});
});
