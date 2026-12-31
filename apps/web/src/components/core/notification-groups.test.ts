import { describe, expect, test } from "bun:test";
import type {
	CoreNotification,
	NotificationActor,
} from "@/components/core/types";
import {
	groupNotifications,
	messageRest,
	readParts,
} from "./notification-groups";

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
	test("a row of more than the server takes at once is marked in parts", () => {
		const ids = Array.from({ length: 401 }, (_, i) => String(i));
		expect(readParts(ids).map((part) => part.length)).toEqual([200, 200, 1]);
		expect(readParts(ids).flat()).toEqual(ids);
		expect(readParts(["1"])).toEqual([["1"]]);
	});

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

	test("every player who asks to join a guild keeps their own row", () => {
		const asks = (id: string, name: string) =>
			note(id, {
				actor: actor(name),
				href: "/guilds/HYPE",
				message: `${name} asked to join [HYPE] Hype.`,
				title: "New join request",
				type: "guild.request",
			});
		const rows = groupNotifications([
			asks("1", "Ana"),
			asks("2", "Bo"),
			asks("3", "Ana"),
		]);
		expect(rows.map((r) => r.ids)).toEqual([["1", "3"], ["2"]]);
	});

	test("invites to different parties keep their own rows", () => {
		const invites = (id: string, name: string, partyId: string) =>
			note(id, {
				actor: actor(name),
				href: "/servers#party",
				message: `${name} invited you to their party.`,
				partyId,
				title: "Party invite",
				type: "party.invite",
			});
		const rows = groupNotifications([
			invites("1", "Ana", "a"),
			invites("2", "Bo", "b"),
			invites("3", "Cy", "a"),
		]);
		expect(rows.map((r) => r.ids)).toEqual([["1", "3"], ["2"]]);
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
