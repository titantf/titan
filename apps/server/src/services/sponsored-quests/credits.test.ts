// The credits of a sponsored quest (#174) add up however it ends: rejected,
// not reviewed, cancelled before and after players have it, out of days, used
// up and taken down. A repeat of any step pays and gives back nothing more.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import type { SponsoredQuestCreateInput } from "@hype/contracts/sponsored-quests";
import {
	type mongoose,
	NotificationModel,
	PlayerQuestModel,
	QuestModel,
	SponsoredQuestPayoutModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REASON = "Looks good";

let helpers: typeof import("./test-helpers");
let players: typeof import("../player-contracts/test-helpers");
let review: typeof import("./review");
let create: typeof import("./create");
let lifecycle: typeof import("./lifecycle");

beforeAll(async () => {
	await setupGameTests([
		"PlayerQuest",
		"Quest",
		"QuestSponsor",
		"SponsoredQuest",
		"SponsoredQuestPayout",
	]);
	helpers = await import("./test-helpers");
	players = await import("../player-contracts/test-helpers");
	review = await import("./review");
	create = await import("./create");
	lifecycle = await import("./lifecycle");
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await players.seedLaw();
});

const later = (ms: number) => new Date(Date.now() + ms);

/** A creator's quest that waits for review: $10 held of their $100. */
async function pending(over: Partial<SponsoredQuestCreateInput> = {}) {
	const sponsor = await helpers.makeCreator();
	const { quest } = await create.proposeSponsoredQuest(
		String(sponsor.userId),
		helpers.proposal(over)
	);
	return { id: quest.id, sponsor };
}

async function live(over: Partial<SponsoredQuestCreateInput> = {}) {
	const made = await pending(over);
	await review.approveSponsoredQuest(made.id, players.STAFF, REASON);
	return made;
}

const statusOf = async (copyId: unknown) =>
	(await PlayerQuestModel.findById(copyId).lean())?.status;

const told = (userId: mongoose.Types.ObjectId, type: string) =>
	NotificationModel.countDocuments({ recipientId: userId, type });

describe("before players have it", () => {
	test("sending it holds the whole reward", async () => {
		const { id, sponsor } = await pending();
		expect(await players.creditsOf(sponsor.userId)).toBe(9000);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 1000,
			status: "pending",
		});
		expect(await QuestModel.countDocuments()).toBe(0);
	});

	test("rejected: everything goes back, once", async () => {
		const { id, sponsor } = await pending();
		const first = await review.rejectSponsoredQuest(id, players.STAFF, REASON);
		expect(first.refundedCents).toBe(1000);
		await expect(
			review.rejectSponsoredQuest(id, players.STAFF, REASON)
		).rejects.toMatchObject({ code: "SPONSORED_QUEST_WRONG_STATE" });
		await lifecycle.runSponsoredLifecycle();
		expect(await players.creditsOf(sponsor.userId)).toBe(helpers.START);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 0,
			refundedCents: 1000,
			status: "rejected",
		});
		expect(await told(sponsor.userId, "sponsored_quest.rejected")).toBe(1);
	});

	test("cancelled: everything goes back, once", async () => {
		const { id, sponsor } = await pending();
		const userId = String(sponsor.userId);
		await review.cancelSponsoredQuest(id, userId);
		await expect(review.cancelSponsoredQuest(id, userId)).rejects.toMatchObject(
			{ code: "SPONSORED_QUEST_WRONG_STATE" }
		);
		expect(await players.creditsOf(sponsor.userId)).toBe(helpers.START);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 0,
			status: "cancelled",
		});
	});

	test("not reviewed for 72 hours: everything goes back, once", async () => {
		const { id, sponsor } = await pending();
		expect(
			await lifecycle.runSponsoredLifecycle(later(71 * HOUR))
		).toMatchObject({ timedOut: 0 });
		const run = await lifecycle.runSponsoredLifecycle(later(73 * HOUR));
		expect(run).toEqual({ ended: 0, failed: 0, settled: 0, timedOut: 1 });
		expect(
			await lifecycle.runSponsoredLifecycle(later(74 * HOUR))
		).toMatchObject({ settled: 0, timedOut: 0 });
		expect(await players.creditsOf(sponsor.userId)).toBe(helpers.START);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 0,
			status: "rejected",
		});
		expect(await told(sponsor.userId, "sponsored_quest.timed_out")).toBe(1);
	});
});

describe("while players have it", () => {
	test("used up: every player is paid, nothing is left, it ends", async () => {
		const { id, sponsor } = await live();
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one player after the other
			const player = await players.makeProfile();
			await helpers.finish(await helpers.giveCopy(player.userId));
			expect(await players.creditsOf(player.userId)).toBe(helpers.REWARD);
		}
		const third = await players.makeProfile();
		expect(await helpers.giveCopy(third.userId)).toBeNull();
		await lifecycle.runSponsoredLifecycle(later(8 * 24 * HOUR));
		expect(await players.creditsOf(sponsor.userId)).toBe(9000);
		const quest = await helpers.expectBalanced(id);
		expect(quest).toMatchObject({
			completions: 2,
			escrowCents: 0,
			paidCents: 1000,
			refundedCents: 0,
			status: "ended",
		});
		expect(quest.settledAt).toBeTruthy();
		expect(await told(sponsor.userId, "sponsored_quest.ended")).toBe(1);
	});

	test("out of days: what nobody finished goes back", async () => {
		const { id, sponsor } = await live();
		const player = await players.makeProfile();
		await helpers.finish(await helpers.giveCopy(player.userId));
		const run = await lifecycle.runSponsoredLifecycle(
			later(7 * 24 * HOUR + MINUTE)
		);
		expect(run).toMatchObject({ ended: 1, failed: 0, settled: 1 });
		expect(await players.creditsOf(sponsor.userId)).toBe(9500);
		expect(await players.creditsOf(player.userId)).toBe(500);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 0,
			paidCents: 500,
			refundedCents: 500,
			status: "ended",
		});
	});

	test("cancelled: free places go back now, a player who has it is still paid", async () => {
		const { id, sponsor } = await live();
		const player = await players.makeProfile();
		const copy = await helpers.giveCopy(player.userId);
		const done = await review.cancelSponsoredQuest(id, String(sponsor.userId));
		expect(done.refundedCents).toBe(500);
		expect(await players.creditsOf(sponsor.userId)).toBe(9500);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 500,
		});
		const other = await players.makeProfile();
		expect(await helpers.giveCopy(other.userId)).toBeNull();
		await helpers.finish(copy);
		expect(await players.creditsOf(player.userId)).toBe(500);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 0,
			paidCents: 500,
			refundedCents: 500,
			status: "cancelled",
		});
	});

	test("cancelled, and the player does not finish: their place goes back too", async () => {
		const { id, sponsor } = await live();
		const player = await players.makeProfile();
		const copy = await helpers.giveCopy(player.userId);
		await review.cancelSponsoredQuest(id, String(sponsor.userId));
		await lifecycle.runSponsoredLifecycle(later(47 * HOUR));
		expect(await players.creditsOf(sponsor.userId)).toBe(9500);
		const over = later(48 * HOUR + 20 * MINUTE);
		expect(await lifecycle.runSponsoredLifecycle(over)).toMatchObject({
			settled: 1,
		});
		expect(await lifecycle.runSponsoredLifecycle(over)).toMatchObject({
			settled: 0,
		});
		expect(await statusOf(copy)).toBe(4);
		expect(await players.creditsOf(sponsor.userId)).toBe(helpers.START);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 0,
			refundedCents: 1000,
		});
	});

	test("taken down: copies close, all that is not paid goes back", async () => {
		const { id, sponsor } = await live({ slots: 3 });
		const paid = await players.makeProfile();
		await helpers.finish(await helpers.giveCopy(paid.userId));
		const holder = await players.makeProfile();
		const copy = await helpers.giveCopy(holder.userId);
		await review.takeDownSponsoredQuest(id, players.STAFF, "Bad text");
		expect(await statusOf(copy)).toBe(2);
		await helpers.finish(copy);
		expect(await players.creditsOf(holder.userId)).toBe(0);
		expect(await players.creditsOf(sponsor.userId)).toBe(9500);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 0,
			paidCents: 500,
			refundedCents: 1000,
			status: "taken_down",
		});
	});

	test("staff do not take down their own; cancelling keeps the copies", async () => {
		const { id, sponsor } = await live();
		const holder = await players.makeProfile();
		const copy = await helpers.giveCopy(holder.userId);
		await expect(
			review.takeDownSponsoredQuest(
				id,
				{
					id: String(sponsor.userId),
					name: "Sponsor",
					steamId: sponsor.steamId,
				},
				"Changed my mind"
			)
		).rejects.toMatchObject({ code: "SPONSORED_QUEST_OWN", status: 403 });
		expect(await helpers.expectBalanced(id)).toMatchObject({
			refundedCents: 0,
			status: "live",
		});
		await helpers.finish(copy);
		expect(await players.creditsOf(holder.userId)).toBe(500);
	});

	test("two payments of one copy at the same moment pay once", async () => {
		const { id } = await live();
		const player = await players.makeProfile();
		const copy = await helpers.giveCopy(player.userId);
		await Promise.all([helpers.finish(copy), helpers.finish(copy)]);
		await helpers.finish(copy);
		expect(await players.creditsOf(player.userId)).toBe(500);
		expect(await SponsoredQuestPayoutModel.countDocuments()).toBe(1);
		await helpers.expectBalanced(id);
	});

	test("the last place goes to one of two players at the same moment", async () => {
		const { id } = await live({ slots: 1 });
		const [a, b] = await Promise.all([
			players.makeProfile(),
			players.makeProfile(),
		]);
		const copies = await Promise.all([
			helpers.giveCopy(a.userId),
			helpers.giveCopy(b.userId),
		]);
		expect(copies.filter(Boolean)).toHaveLength(1);
		await helpers.expectBalanced(id);
	});
});
