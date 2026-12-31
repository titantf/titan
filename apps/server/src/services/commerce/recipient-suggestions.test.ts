// Gift recipient suggestions (#839) with the shared player ranking (#1056):
// contacts by how much they interacted, an online contact lifted above an
// offline one, then online strangers; never the sender, never a banned
// player, never someone who is neither a contact nor online.
import { describe, expect, test } from "bun:test";

import { BanModel, FollowModel } from "@hype/db";

import { forgetContacts } from "../social/contacts";
import { matchingUserIds } from "../social/player-suggestions";
import { rankRecipients, suggestRecipients } from "./recipient-suggestions";
import { makeUser, profileOf, setupTestDb } from "./test-helpers";

setupTestDb("recipient-suggestions");

const ago = (now: Date, minutes: number) =>
	new Date(now.getTime() - minutes * 60_000);

describe("recipient suggestions", () => {
	test("contacts first, online ones lifted, then online players, without self or banned", async () => {
		forgetContacts();
		const now = new Date();
		const me = await makeUser({}, { lastSeenWebAt: now });
		const friend = await makeUser({}, { lastSeenWebAt: ago(now, 600) });
		const fan = await makeUser({}, { lastSeenWebAt: ago(now, 5) });
		const recent = await makeUser({}, { lastSeenWebAt: ago(now, 1) });
		const banned = await makeUser({}, { lastSeenWebAt: ago(now, 2) });
		await makeUser(); // never on the site, no contact
		await FollowModel.create([
			{ followeeId: friend, followerId: me },
			{ followeeId: me, followerId: friend },
			{ followeeId: me, followerId: fan },
		]);
		await BanModel.create({
			lengthSeconds: 0,
			permanent: true,
			reason: "Cheating",
			steamId: (await profileOf(banned))?.steamId ?? "",
		});

		const items = await suggestRecipients(String(me), 8, now);
		// The fan follows the sender and is online (6 + the online boost), the
		// offline friend scores 30, the online stranger only the online bonus.
		expect(items.map((i) => i.id)).toEqual([
			String(fan),
			String(friend),
			String(recent),
		]);
		expect(items.map((i) => i.online)).toEqual([true, false, true]);
		expect(items.map((i) => i.reason)).toEqual([
			"Follows you",
			"Friends",
			null,
		]);

		// Typed: the search's matches with the sender's contacts first; a
		// contact whose name starts with the query joins them.
		const ranked = await rankRecipients(
			String(me),
			"user",
			[recent, friend].map((id) => ({ id: String(id) })),
			now
		);
		expect(ranked.map((i) => i.id)).toEqual([
			String(fan),
			String(friend),
			String(recent),
		]);
	});

	test("a player whose name is a number is found by it", async () => {
		const leet = await makeUser({}, { name: "1337" });
		expect(await matchingUserIds("1337", 8)).toEqual([String(leet)]);
	});
});
