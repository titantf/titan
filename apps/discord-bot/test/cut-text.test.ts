// Text cut at a limit: never half an emoji, which cannot be put into a URL and
// shows as a broken character, and never a button without a label.
import { describe, expect, test } from "bun:test";

import { cleanText, cutText } from "../src/text";
import { bot } from "./game-bot";
import { servers } from "./game-fixtures";
import { events } from "./world-fixtures";

const STRING = 3;
/** Every emoji is two characters long, so an odd limit falls inside one. */
const emoji = (count: number) => "😀".repeat(count);

describe("cutting text", () => {
	test("an emoji on the limit goes as a whole", () => {
		expect(cutText("abcdef", 3)).toBe("abc");
		expect(cutText(emoji(3), 4)).toBe(emoji(2));
		expect(cutText(emoji(3), 5)).toBe(emoji(2));
		expect(cutText(emoji(3), 6)).toBe(emoji(3));
		expect(cleanText(emoji(3), 4)).toBe(`${emoji(1)}…`);
	});
});

describe("commands with an emoji on the limit", () => {
	for (const [name, option] of [
		["guild", "tag"],
		["item", "name"],
		["market", "name"],
		["rank", "player"],
	] as const) {
		test(`/${name} looks up text that fits into a URL`, async () => {
			const { calls, run } = bot();
			await run(name, undefined, [
				{ name: option, type: STRING, value: `a${emoji(40)}` },
			]);
			expect(calls).toHaveLength(1);
			expect(calls[0]).toContain(`a${emoji(3)}`);
			// Throws on half an emoji.
			expect(encodeURIComponent(calls[0] ?? "")).not.toBe("");
		});
	}

	test("/servers join button", async () => {
		const { run } = bot({
			servers: () =>
				Promise.resolve(
					servers({
						servers: servers().servers.map((s) => ({
							...s,
							name: `a${emoji(20)}`,
						})),
					})
				),
		});
		const { buttons } = await run("servers");
		expect(buttons[1]?.label).toBe(`Join a${emoji(13)}…`);
	});
});

describe("/events button labels", () => {
	const labelOf = async (title: string) => {
		const { run } = bot({
			events: () =>
				Promise.resolve(
					events({
						events: events()
							.events.slice(0, 1)
							.map((e) => ({ ...e, title })),
					})
				),
		});
		return (await run("events")).buttons[1]?.label;
	};

	test("a title of invisible characters still gives a label", async () => {
		expect(await labelOf("\u200b")).toBe("Event");
	});

	test("a long title is not cut inside an emoji", async () => {
		expect(await labelOf(emoji(30))).toBe(`${emoji(19)}…`);
	});
});
