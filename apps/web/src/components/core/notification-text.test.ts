import { describe, expect, test } from "bun:test";
import type {
	CoreNotification,
	NotificationActor,
} from "@/components/core/types";
import { groupNotifications } from "./notification-groups";
import { notificationText, splitAction } from "./notification-text";

const actor = (
	name: string,
	steamId: string | null = name
): NotificationActor => ({ avatar: null, name, steamId });

const note = (over: Partial<CoreNotification>): CoreNotification => ({
	actor: null,
	category: "activity",
	createdAt: "2026-12-09T00:00:00.000Z",
	href: "/activity/1",
	id: "1",
	message: "",
	read: true,
	title: "New Like",
	type: "legacy.new_like",
	viewed: true,
	...over,
});

const textOf = (over: Partial<CoreNotification>) => {
	const [entry] = groupNotifications([note(over)]);
	if (!entry) {
		throw new Error("no row");
	}
	return notificationText(entry);
};

describe("notification sentences", () => {
	test("a quote moves to the second line, stored text left as it is", () => {
		expect(
			textOf({
				actor: actor("DF"),
				message: `DF liked your forum comment: "They aren\\'t gone but..."`,
			})
		).toEqual({
			action: "liked your forum comment",
			detail: "They aren\\'t gone but...",
			lead: { kind: "players" },
		});
	});

	test("a party invite: who, then the party's title", () => {
		expect(
			textOf({
				actor: actor("DF"),
				message: 'DF invited you to join their party: "Payload: all night"',
				type: "lfg.invite",
			})
		).toEqual({
			action: "invited you to join their party",
			detail: "Payload: all night",
			lead: { kind: "players" },
		});
	});

	test("every type reads as name, action, then detail", () => {
		expect(splitAction(" has mentioned you in a forum comment.")).toEqual({
			action: "mentioned you in a forum comment",
			detail: null,
		});
		expect(splitAction(" followed you back. You are now friends.")).toEqual({
			action: "followed you back",
			detail: "You are now friends.",
		});
		expect(
			splitAction(" sent you a supply order: Keys. It is in your inventory.")
		).toEqual({
			action: "sent you a supply order",
			detail: "Keys. It is in your inventory.",
		});
		expect(splitAction(" has accepted your trade offer.")).toEqual({
			action: "accepted your trade offer",
			detail: null,
		});
		expect(splitAction(" asked to join [TF2] Titans.")).toEqual({
			action: "asked to join [TF2] Titans",
			detail: null,
		});
	});

	test("a gone or renamed player keeps the stored name as plain text", () => {
		expect(
			textOf({
				actor: actor("Old Friend", null),
				message: "Old Friend commented on your post.",
			})
		).toEqual({
			action: "commented on your post",
			detail: null,
			lead: { kind: "name", name: "Old Friend" },
		});
		expect(
			textOf({
				actor: actor("NewName"),
				message: "OldName has sent you a trade offer.",
			})
		).toEqual({
			action: "sent you a trade offer",
			detail: null,
			lead: { kind: "players" },
		});
	});

	test("a row with no player leads with its title", () => {
		expect(
			textOf({
				category: "system",
				message: "The servers restart at 02:00.",
				title: "Scheduled maintenance",
			})
		).toEqual({
			action: "",
			detail: "The servers restart at 02:00.",
			lead: { kind: "title", title: "Scheduled maintenance" },
		});
	});
});
