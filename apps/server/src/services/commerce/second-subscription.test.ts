// Two Titan+ card subscriptions of one player (#5890): staff hear of it once,
// and nothing is cancelled. Discord is a fake: nothing leaves the test.
import { beforeEach, describe, expect, test } from "bun:test";
import type { PolarSubscription } from "@hype/auth/lib/polar-hooks";
import {
	DiscordFeedPostModel,
	mongoose,
	PlusSubscriptionModel,
} from "@hype/db";

import { handleSubscription } from "./polar";
import {
	postSecondSubscription,
	postSecondSubscriptions,
} from "./second-subscription";
import { makeUser, setupTestDb } from "./test-helpers";

setupTestDb("second_subscription");

const IDS = { titanPlus: "prod_plus" };
const DAY_MS = 86_400_000;
const WEBHOOK = "https://discord.com/api/webhooks/1/test";

/** Discord taking every post. */
function discord() {
	const bodies: string[] = [];
	const fetchImpl = (_url: string, init: RequestInit) => {
		bodies.push(String(init.body));
		return Promise.resolve(Response.json({ id: "42" }));
	};
	return { bodies, deps: { fetchImpl, webhook: WEBHOOK } };
}

/** Polar tells us of a new subscription; returns its id. */
async function subscribe(
	userId: string,
	fields: Record<string, unknown> = {}
): Promise<string> {
	const id = `sub_${new mongoose.Types.ObjectId().toHexString()}`;
	await handleSubscription(
		{
			cancelAtPeriodEnd: false,
			currentPeriodEnd: new Date(Date.now() + 30 * DAY_MS),
			currentPeriodStart: new Date(),
			customer: { externalId: userId },
			id,
			productId: IDS.titanPlus,
			status: "active",
			...fields,
		} as unknown as PolarSubscription,
		"active",
		IDS
	);
	return id;
}

const newUser = async () => String(await makeUser());

beforeEach(async () => {
	await Promise.all([
		DiscordFeedPostModel.deleteMany({}),
		PlusSubscriptionModel.deleteMany({}),
	]);
});

describe("a second subscription", () => {
	test("is told to staff once, without the player, and both stay", async () => {
		const userId = await newUser();
		const { bodies, deps } = discord();
		const first = await subscribe(userId);
		expect(await postSecondSubscription(userId, deps)).toBeNull();
		const second = await subscribe(userId);
		expect(await postSecondSubscription(userId, deps)).toBe("sent");
		expect(await postSecondSubscription(userId, deps)).toBe("duplicate");
		expect(await postSecondSubscriptions(deps)).toBe(0);
		expect(bodies).toHaveLength(1);
		expect(bodies[0]).toContain(first);
		expect(bodies[0]).toContain(second);
		expect(bodies[0]).not.toContain(userId);
		expect(
			await PlusSubscriptionModel.countDocuments({
				cancelAtPeriodEnd: false,
				revokedAt: null,
				status: "active",
				userId,
			})
		).toBe(2);
	});

	test("next to one with a refused renewal counts too", async () => {
		const userId = await newUser();
		const { deps } = discord();
		await subscribe(userId, { status: "past_due" });
		await subscribe(userId);
		expect(await postSecondSubscription(userId, deps)).toBe("sent");
	});

	test("after one that is set to end or over is fine", async () => {
		const userId = await newUser();
		const { bodies, deps } = discord();
		await subscribe(userId, { cancelAtPeriodEnd: true });
		await subscribe(userId, {
			currentPeriodEnd: new Date(Date.now() - DAY_MS),
		});
		await subscribe(userId);
		expect(await postSecondSubscription(userId, deps)).toBeNull();
		expect(await postSecondSubscriptions(deps)).toBe(0);
		expect(bodies).toHaveLength(0);
	});

	test("the hourly run posts what is missing, per player", async () => {
		const [twice, once] = [await newUser(), await newUser()];
		const { bodies, deps } = discord();
		await subscribe(twice);
		await subscribe(once);
		const second = await subscribe(twice);
		expect(await postSecondSubscriptions(deps)).toBe(1);
		expect(await postSecondSubscriptions(deps)).toBe(0);
		expect(bodies).toHaveLength(1);
		expect(bodies[0]).toContain(second);
	});
});
