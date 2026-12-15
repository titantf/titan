import { describe, expect, test } from "bun:test";

import { groupNotifications, messageRest } from "./notification-groups";
import type { CoreNotification, NotificationActor } from "./types";

const actor = (
	name: string,
	steamId: string | null = name
): NotificationActor => ({
	avatar: null,
	name,
	steamId,
});

const note = (
	id: string,
	over: Partial<CoreNotification> = {}
): CoreNotification => ({
	actor: null,
	category: "activity",
	createdAt: "2026-12-09T00:00:00.000Z",
	href: "/activity/1",
	id,
	message: "",
	read: true,
	title: "New Like",
	type: "post.like",
	viewed: true,
	...over,
});

const like = (id: string, name: string, over: Partial<CoreNotification> = {}) =>
	note(id, {
		actor: actor(name),
		message: `${name} liked your post.`,
		...over,
	});

describe("notification rows", () => {
	test("the message splits after the player's name only on a word edge", () => {
		expect(messageRest(like("1", "Ana"))).toBe(" liked your post.");
		expect(
			messageRest(
				note("2", { actor: actor("Ana"), message: "Anabel liked it." })
			)
		).toBeNull();
		expect(
			messageRest(
				note("3", { actor: actor("Ana", null), message: "Ana liked it." })
			)
		).toBeNull();
	});

	test("likes on the same post join the newest, with each player once", () => {
		const rows = groupNotifications([
			like("1", "Ana", { read: false }),
			note("2", { category: "system", message: "Server restart tonight." }),
			like("3", "Bo"),
			like("4", "Ana"),
			like("5", "Cy", { href: "/activity/2" }),
		]);
		expect(rows.map((r) => r.ids)).toEqual([["1", "3", "4"], ["2"], ["5"]]);
		expect(rows[0]?.actors.map((a) => a.name)).toEqual(["Ana", "Bo"]);
		expect(rows[0]?.read).toBe(false);
		expect(rows[1]?.actors).toEqual([]);
	});

	test("a gone player never joins a group", () => {
		const gone = note("1", {
			actor: { avatar: null, name: null, steamId: null },
			message: "Ana liked your post.",
		});
		const rows = groupNotifications([gone, like("2", "Ana")]);
		expect(rows.map((r) => r.ids)).toEqual([["1"], ["2"]]);
		expect(rows[0]?.actors).toEqual([]);
		expect(rows[0]?.rest).toBeNull();
	});
});
