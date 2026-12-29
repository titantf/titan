// Staff alerts about withdrawals: where they go, how often, and what they say.
// Nothing reaches Discord: every request is a fake.
import { describe, expect, test } from "bun:test";
import { DiscordFeedPostModel, ServerLogModel } from "@hype/db";

import { setupTestDb } from "../commerce/test-helpers";
import { DISCORD_API } from "../discord-feeds/bot";
import {
	alertPayoutOnce,
	alertPayouts,
	PAYOUTS_PATH,
	payoutAlertMessage,
	sendTestPayoutAlert,
} from "./payout-alert";

setupTestDb("payout-alert");

const CHANNEL = "123456789012345678";
const JOB = "tradebot-expire-orders";
const NOW = new Date("2026-05-01T12:00:00Z");

const TEST_SENT = /sent a test withdrawal alert \(sent\)/;

const staff = {
	id: "6765a1b2c3d4e5f60000beef",
	name: "Some Admin",
	steamId: "76561198000000001",
};

interface Embed {
	description: string;
	title: string;
	url: string;
}
const embedOf = (message: Record<string, unknown>) =>
	(message.embeds as Embed[])[0];

/** Discord with `status` for every new message. */
function discord(status = 200) {
	const posts: { body: Record<string, unknown>; url: string }[] = [];
	return {
		deps: {
			fallback: null,
			fetchImpl: (url: string, init: RequestInit) => {
				if (init.method === "POST" && init.body) {
					posts.push({ body: JSON.parse(String(init.body)), url });
				}
				return Promise.resolve(Response.json({ id: "42" }, { status }));
			},
			now: NOW,
			target: {
				channelId: CHANNEL,
				kind: "bot" as const,
				token: "bot-token",
			},
		},
		posts,
	};
}

describe("withdrawal alerts", () => {
	test("go to the staff channel as the titan.tf bot", async () => {
		const { deps, posts } = discord();
		const claims: string[] = [];
		const claim = (job: string, kind: string) => {
			claims.push(`${job} ${kind}`);
			return Promise.resolve(true);
		};
		expect(
			await alertPayouts(JOB, "payouts-line-stuck", { ...deps, claim })
		).toBe("sent");
		expect(claims).toEqual([`${JOB} payouts-line-stuck`]);
		expect(posts).toHaveLength(1);
		expect(posts[0]?.url).toBe(`${DISCORD_API}/channels/${CHANNEL}/messages`);
		const embed = embedOf(posts[0]?.body ?? {});
		expect(embed?.title).toBe("Approved withdrawals wait");
		expect(embed?.url.endsWith(PAYOUTS_PATH)).toBe(true);
		const row = await DiscordFeedPostModel.findOne({ feed: "tickets" }).lean();
		expect(row?.state).toBe("sent");
	});

	test("say nothing while the hour of the last one runs", async () => {
		const { deps, posts } = discord();
		const claim = () => Promise.resolve(false);
		expect(await alertPayouts(JOB, "payouts-review", { ...deps, claim })).toBe(
			"duplicate"
		);
		expect(posts).toHaveLength(0);
	});

	test("never stop the job", async () => {
		const { deps } = discord();
		const claim = () => Promise.reject(new Error("no database"));
		expect(await alertPayouts(JOB, "payouts-review", { ...deps, claim })).toBe(
			"failed"
		);
	});

	test("about one withdrawal come once, however often the job looks", async () => {
		const { deps, posts } = discord();
		const nextDay = { ...deps, now: new Date(NOW.getTime() + 86_400_000) };
		expect(await alertPayoutOnce("payout-no-end", "w1", deps)).toBe("sent");
		expect(await alertPayoutOnce("payout-no-end", "w1", nextDay)).toBe(
			"duplicate"
		);
		expect(await alertPayoutOnce("payout-no-end", "w2", deps)).toBe("sent");
		expect(posts).toHaveLength(2);
		expect(embedOf(posts[0]?.body ?? {})?.title).toBe(
			"A sent withdrawal has no end"
		);
	});

	test("ping nobody", () => {
		expect(payoutAlertMessage("payouts-review").allowed_mentions).toEqual({
			parse: [],
		});
	});
});

describe("test alert", () => {
	test("is the real alert, marked as a test, and is logged", async () => {
		const { deps, posts } = discord();
		expect(await sendTestPayoutAlert(staff, deps)).toEqual({ sent: true });
		const embed = embedOf(posts[0]?.body ?? {});
		expect(embed?.title).toBe("TEST: Approved withdrawals wait");
		expect(embed?.description).toContain("This is a test.");
		const log = await ServerLogModel.findOne({
			message: TEST_SENT,
		}).lean();
		expect(log?.name).toBe(staff.name);
	});

	test("says so when Discord does not take it", async () => {
		const { deps } = discord(400);
		const later = { ...deps, now: new Date(NOW.getTime() + 1000) };
		await expect(sendTestPayoutAlert(staff, later)).rejects.toMatchObject({
			code: "ALERT_NOT_SENT",
			status: 503,
		});
	});
});
