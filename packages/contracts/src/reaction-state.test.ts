/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	TRAY_REACTIONS,
	whoReacted,
	withMarks,
	withReaction,
} from "./reaction-state";

const SITE_EMOTE = "5f0000000000000000000001";

const emote = (id: string) => ({ id, image: "", mine: true, name: id });
const group = (id: string, count: number, mine: boolean) => ({
	count,
	emote: emote(id),
	mine,
	reactors: ["Ana"],
});

const add = { emote: emote("a"), reacted: true };
const takeBack = { emote: emote("a"), reacted: false };

describe("withReaction", () => {
	test("adds the viewer to a reaction and takes them back", () => {
		const groups = [group("a", 2, false), group("b", 1, false)];
		const added = withReaction(groups, add);
		expect(added).toEqual([group("a", 3, true), group("b", 1, false)]);
		expect(withReaction(added, takeBack)).toEqual(groups);
	});

	test("starts a new reaction, and drops one nobody is left in", () => {
		const started = withReaction([], add);
		expect(started.map((g) => [g.count, g.mine])).toEqual([[1, true]]);
		expect(withReaction(started, takeBack)).toEqual([]);
	});

	test("changes nothing when the server already has it", () => {
		const mine = [group("a", 2, true)];
		const others = [group("b", 2, false)];
		expect(withReaction(mine, add)).toBe(mine);
		expect(withReaction(others, takeBack)).toBe(others);
	});
});

describe("withMarks", () => {
	const server = [group("a", 2, false)];

	test("shows a reaction that is still being saved, whatever the server says", () => {
		const shown = withMarks(server, { a: { ...add, at: null } }, 900);
		expect(shown).toEqual([group("a", 3, true)]);
	});

	test("keeps a saved one until a later answer is in", () => {
		const marks = { a: { ...add, at: 500 } };
		expect(withMarks(server, marks, 0)[0]?.count).toBe(3);
		expect(withMarks(server, marks, 500)).toBe(server);
	});
});

describe("whoReacted", () => {
	test("names an emoji by itself and an emote with its colons", () => {
		expect(whoReacted(group("👍", 1, false))).toBe("Ana reacted with 👍");
		expect(whoReacted(group(SITE_EMOTE, 1, false))).toBe(
			`Ana reacted with :${SITE_EMOTE}:`
		);
	});

	test("stops at fifteen names", () => {
		const reactors = Array.from({ length: 18 }, (_, i) => `P${i}`);
		expect(whoReacted({ ...group("👍", 18, false), reactors })).toEndWith(
			"P14 and 3 more reacted with 👍"
		);
	});
});

test("the tray starts with the heart, and each one has a name to say", () => {
	expect(TRAY_REACTIONS[0]?.name).toBe("Heart");
	expect(TRAY_REACTIONS).toHaveLength(6);
	expect(TRAY_REACTIONS.every(({ name }) => name.length > 2)).toBe(true);
});
