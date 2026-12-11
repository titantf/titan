// Secret Santa: sign-up (wish note, likes, leaving) and the 24 hour
// confirmation window, edges included.
import { beforeEach, describe, expect, test } from "bun:test";

import { SecretSantaEntryModel } from "@hype/db";

import { confirmEntry, leaveEvent, saveEntry } from "./entries";
import {
	codeOf,
	dec,
	entryOf,
	GOOD_SCORE,
	makeEvent,
	makeItem,
	makePlayer,
	setupSantaDb,
	wipe,
} from "./test-helpers";

setupSantaDb();
beforeEach(wipe);

describe("sign-up", () => {
	test("join, edit, leave; the wish is cleaned and capped, likes are checked", async () => {
		await makeEvent();
		const player = await makePlayer();
		const trail = await makeItem({ name: "Wonder Trail" });
		const card = await makeItem({ fn: "Item_Gift10", name: "$10 Gift Card" });
		await saveEntry(
			player,
			GOOD_SCORE,
			{
				likes: [
					{ kind: "category", value: "Battle Call" },
					{ kind: "item", value: String(trail) },
					{ kind: "category", value: "Battle Call" },
				],
				wish: `  A trail\u0007 please \n\n\n thanks ${"x".repeat(400)}`,
			},
			dec(3)
		);
		const entry = await entryOf(player);
		expect(entry?.state).toBe("joined");
		expect(entry?.wish.startsWith("A trail please\nthanks")).toBe(true);
		expect(entry?.wish.length).toBeLessThanOrEqual(280);
		expect(entry?.likes).toHaveLength(2);

		const save =
			(likes: { kind: "category" | "item"; value: string }[]) => () =>
				saveEntry(player, GOOD_SCORE, { likes, wish: "" }, dec(3));
		expect(await codeOf(save([{ kind: "category", value: "Any" }]))).toBe(
			"UNKNOWN_LIKE"
		);
		expect(await codeOf(save([{ kind: "category", value: "Nope" }]))).toBe(
			"UNKNOWN_LIKE"
		);
		expect(await codeOf(save([{ kind: "item", value: String(card) }]))).toBe(
			"UNKNOWN_LIKE"
		);
		expect(
			await codeOf(
				save(
					["Trail", "Emote", "REM", "Chest", "Badge", "Weapon"].map(
						(value) => ({
							kind: "category" as const,
							value,
						})
					)
				)
			)
		).toBe("TOO_MANY_LIKES");

		await saveEntry(player, GOOD_SCORE, { likes: [], wish: "Changed" }, dec(4));
		expect(await SecretSantaEntryModel.countDocuments({})).toBe(1);
		expect((await entryOf(player))?.wish).toBe("Changed");
		await leaveEvent(player, dec(10, 23));
		expect(await entryOf(player)).toBeNull();
	});

	test("closed outside the sign-up window, and for players who are not eligible", async () => {
		await makeEvent();
		const player = await makePlayer();
		const join = (now: Date) => () =>
			saveEntry(player, GOOD_SCORE, { likes: [], wish: "" }, now);
		expect(await codeOf(join(new Date(Date.UTC(2026, 10, 30, 23, 59))))).toBe(
			"SIGNUP_CLOSED"
		);
		expect(await codeOf(join(dec(11)))).toBe("SIGNUP_CLOSED");
		expect(await codeOf(join(dec(10, 23, 59)))).toBe("OK");
		expect(await codeOf(() => leaveEvent(player, dec(11)))).toBe(
			"SIGNUP_CLOSED"
		);
		const low = await makePlayer({ score: 2000 });
		expect(
			await codeOf(() => saveEntry(low, 2000, { likes: [], wish: "" }, dec(3)))
		).toBe("NOT_ELIGIBLE");
		expect(await entryOf(low)).toBeNull();
	});

	test("two first saves at once leave one entry", async () => {
		await makeEvent();
		const player = await makePlayer();
		await Promise.all(
			["a", "b", "c"].map((wish) =>
				saveEntry(player, GOOD_SCORE, { likes: [], wish }, dec(3))
			)
		);
		expect(await SecretSantaEntryModel.countDocuments({})).toBe(1);
	});
});

describe("confirmation", () => {
	test("only inside the 24 hour window; twice is once", async () => {
		await makeEvent();
		const player = await makePlayer();
		const outsider = await makePlayer();
		await saveEntry(player, GOOD_SCORE, { likes: [], wish: "" }, dec(3));
		const confirm = (now: Date) => () => confirmEntry(player, now);
		expect(await codeOf(confirm(dec(10, 23, 59)))).toBe("CONFIRM_CLOSED");
		expect(await codeOf(confirm(dec(12)))).toBe("CONFIRM_CLOSED");
		expect(await codeOf(() => confirmEntry(outsider, dec(11, 1)))).toBe(
			"NOT_SIGNED_UP"
		);
		expect(await codeOf(confirm(dec(11)))).toBe("OK");
		const first = (await entryOf(player))?.confirmedAt;
		expect(await codeOf(confirm(dec(11, 23, 59)))).toBe("OK");
		expect((await entryOf(player))?.confirmedAt).toEqual(first);
		expect((await entryOf(player))?.state).toBe("confirmed");
	});
});
