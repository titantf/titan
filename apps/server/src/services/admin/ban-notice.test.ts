// The ban notice email of a website ban: one per ban, also for an account
// without a SteamID, which has no Ban row to name the ban by.
//   cd apps/server && bun test src/services/admin/ban-notice.test.ts
import { afterEach, describe, expect, test } from "bun:test";
import { BanModel, UserModel } from "@hype/db";

import { makeUser, setupTestDb } from "../commerce/test-helpers";
import { registerEmailEnqueue } from "../email/queue";
import { settleEmailTriggers } from "../email/triggers";
import type { EnqueueEmailInput } from "../email/types";
import { banFromWebsite } from "./bans";

setupTestDb("admin-ban-notice");

/** The site itself (no staff grant to check). */
const SITE = { id: null, name: "Titan", steamId: null };

afterEach(() => registerEmailEnqueue(null));

/** The notices that are queued from now on. */
function queuedMails(): EnqueueEmailInput[] {
	const mails: EnqueueEmailInput[] = [];
	registerEmailEnqueue((input) => {
		mails.push(input);
		return Promise.reject(new Error("not sent in this test"));
	});
	return mails;
}

/** Ban the same account twice, a day apart; the notices that were queued. */
async function twoBans(steamId: string | null) {
	const userId = await makeUser({}, steamId ? { steamId } : {});
	await UserModel.create({
		_id: userId,
		email: `${String(userId)}@example.test`,
		name: "Dana",
	});
	const mails = queuedMails();
	const ban = (at: string) =>
		banFromWebsite(
			SITE,
			{
				expiresInDays: 1,
				reason: "Scamming",
				target: { id: userId, label: "Dana", steamId },
			},
			new Date(at)
		);
	const first = await ban("2026-12-01T10:00:00Z");
	const second = await ban("2026-12-03T10:00:00Z");
	await settleEmailTriggers();
	return { first, mails, second, userId: String(userId) };
}

describe("the ban notice", () => {
	test("each ban has its own, named by its Ban row", async () => {
		const { first, mails, second } = await twoBans("76561199900486001");
		expect(await BanModel.countDocuments({ reason: "Scamming" })).toBe(2);
		expect(mails.map((m) => m.idempotencyKey)).toEqual([
			`ban-notice:${first.banId}`,
			`ban-notice:${second.banId}`,
		]);
	});

	test("an account without a SteamID is told of a later ban too", async () => {
		const { mails, userId } = await twoBans(null);
		const keys = mails.map((m) => m.idempotencyKey);
		expect(keys).toHaveLength(2);
		expect(new Set(keys).size).toBe(2);
		expect(mails.every((m) => m.kind === "ban-notice")).toBe(true);
		expect(mails.every((m) => m.userId === userId)).toBe(true);
	});

	test("a day's ban next to a longer one tells the end of the longer one", async () => {
		const at = new Date("2026-12-01T10:00:00Z");
		for (const [days, until] of [
			[undefined, null],
			[30, "2026-12-31T10:00:00.000Z"],
		] as const) {
			const steamId = days ? "76561199900486003" : "76561199900486002";
			// biome-ignore lint/performance/noAwaitInLoops: one account after the other
			const userId = await makeUser({}, { steamId });
			await UserModel.create({
				_id: userId,
				email: `${String(userId)}@example.test`,
				name: "Dana",
			});
			const mails = queuedMails();
			const target = { id: userId, label: "Dana", steamId };
			await banFromWebsite(
				SITE,
				{ expiresInDays: days, reason: "Cheating", target },
				at
			);
			await banFromWebsite(
				SITE,
				{ expiresInDays: 1, reason: "Mic spam", target },
				at
			);
			await settleEmailTriggers();
			expect(mails.map((m) => m.data)).toEqual([
				{ expiresAt: until, reason: "Cheating" },
				{ expiresAt: until, reason: "Cheating" },
			]);
		}
	});
});
