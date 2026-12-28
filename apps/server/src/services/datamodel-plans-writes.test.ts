// Write-path guards for the datamodel review (r5): the forum comment-like
// notification dedupe reads only the author's recent notifications, and
// coupon codes are unique for new coupons (also against legacy rows).
import { describe, expect, test } from "bun:test";
import {
	CouponModel,
	ForumCommentModel,
	ForumThreadModel,
	NotificationModel,
} from "@hype/db";

import { profiledReads, readsOn } from "../testing/plan-checks";
import { createCoupon } from "./commerce/coupons";
import { oid, raw, setupPlanDatabase, t0 } from "./datamodel-plans.fixtures";
import { toggleCommentLike } from "./forum/comments";

setupPlanDatabase("writes", []);

describe("forum comment-like notification dedupe", () => {
	test("reads only the author's recent notifications", async () => {
		const author = oid();
		const threadId = oid();
		await raw(NotificationModel, (i) => ({
			createdAt: new Date(t0 + i * 1000),
			message: "old",
			recipientId: author,
			title: "old",
			type: "forum.comment.reply",
		}));
		await ForumThreadModel.create({
			_id: threadId,
			authorId: author,
			steamId: "76561198000000001",
			title: "Thread",
		});
		const [comment] = await ForumCommentModel.create([
			{
				authorId: author,
				message: "hello",
				steamId: "76561198000000001",
				threadId,
			},
		]);
		const ops = await profiledReads(async () => {
			const res = await toggleCommentLike(
				{ id: String(oid()), role: "user" },
				String(comment?._id),
				true
			);
			expect(res.liked).toBe(true);
		});
		const reads = readsOn(ops, "notifications").filter(
			(op) => op.command?.find || op.command?.aggregate
		);
		expect(reads.length).toBeGreaterThanOrEqual(1);
		for (const op of reads) {
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(5);
		}
		expect(
			await NotificationModel.countDocuments({
				recipientId: author,
				type: "forum.comment.like",
			})
		).toBe(1);
	});
});

describe("coupon codes are unique for new coupons", () => {
	const reward = { amount: 400, type: "gems" } as const;
	const input = (code: string) => ({
		code,
		comments: "",
		reward,
		uses: 0,
		validSeconds: 0,
	});

	test("a second coupon with the same code is 409 COUPON_EXISTS", async () => {
		await createCoupon(input("DUPE"));
		await expect(createCoupon(input(" DUPE "))).rejects.toMatchObject({
			code: "COUPON_EXISTS",
			status: 409,
		});
		expect(await CouponModel.countDocuments({ code: "DUPE" })).toBe(1);
	});

	test("concurrent creates hit the unique index", async () => {
		const results = await Promise.allSettled(
			Array.from({ length: 4 }, () => createCoupon(input("RACE")))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await CouponModel.countDocuments({ code: "RACE" })).toBe(1);
	});

	test("a code shared by imported legacy rows cannot be reused", async () => {
		await CouponModel.collection.insertMany([
			{ code: "LEGACY", legacyId: 1, rewardAmount: 1, rewardType: "gems" },
			{ code: "LEGACY", legacyId: 2, rewardAmount: 1, rewardType: "gems" },
		]);
		await expect(createCoupon(input("LEGACY"))).rejects.toMatchObject({
			code: "COUPON_EXISTS",
		});
	});
});
