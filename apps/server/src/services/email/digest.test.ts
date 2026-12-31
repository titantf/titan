// The daily digest email: which switch a notification obeys in it, and that
// two digests in a row neither repeat nor leave out a notification.
//   cd apps/server && bun test src/services/email/digest.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import type { PushCategory } from "@hype/contracts/push-limits";

import { failOnCall } from "../market/testing/failpoint";

process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const {
	EmailAddressModel,
	EmailOutboxModel,
	mongoose,
	NotificationModel,
	UserModel,
} = await import("@hype/db");
const { makeUser, setupTestDb } = await import("../commerce/test-helpers");
const { sendDailyDigests } = await import("./digest");

setupTestDb("email-digest");

let seq = 0;
async function subscriber(optOut: string[] = []): Promise<string> {
	seq += 1;
	const address = `digest-${seq}@example.test`;
	const userId = await makeUser({}, { contactEmail: address });
	await EmailAddressModel.create({
		address,
		optIn: ["digest"],
		optOut,
		userId,
		verifiedAt: new Date(),
	});
	return String(userId);
}

const tell = (
	recipientId: string,
	at: string,
	row: {
		category: PushCategory;
		message: string;
		title?: string;
		type: string;
	}
) =>
	NotificationModel.create({
		title: row.message,
		...row,
		createdAt: new Date(at),
		recipientId,
	});

const sale = (recipientId: string, at: string, message: string) =>
	tell(recipientId, at, {
		category: "market",
		message,
		type: "market.listing.sold",
	});

interface Section {
	category: string;
	count: number;
	items: string[];
}

/** Runs the job at `at` and returns the sections of the mail it made, if any. */
async function digestAt(userId: string, at: string): Promise<Section[] | null> {
	const { queued } = await sendDailyDigests({ now: new Date(at) });
	if (queued === 0) {
		return null;
	}
	const idempotencyKey = `daily-digest:${userId}:${at.slice(0, 10)}`;
	// The row gets the time of the run, not of the test.
	await EmailOutboxModel.collection.updateOne(
		{ idempotencyKey },
		{ $set: { createdAt: new Date(at) } }
	);
	const mail = await EmailOutboxModel.findOne({ idempotencyKey })
		.orFail()
		.lean();
	return (mail.data as { sections: Section[] }).sections;
}

const messages = (sections: Section[] | null) =>
	sections?.flatMap((s) => s.items) ?? null;

beforeEach(async () => {
	await Promise.all([
		EmailAddressModel.deleteMany({}),
		EmailOutboxModel.deleteMany({}),
		NotificationModel.deleteMany({}),
	]);
});

describe("the switch of a notification", () => {
	const fill = async (userId: string) => {
		const at = "2026-12-01T20:00:00Z";
		await tell(userId, at, {
			category: "forum",
			message: "a reaction",
			type: "forum.reaction",
		});
		await tell(userId, at, {
			category: "forum",
			message: "a reply",
			type: "forum.reply",
		});
		await tell(userId, at, {
			category: "activity",
			message: "a medal",
			type: "medal.earned",
		});
		await tell(userId, at, {
			category: "activity",
			message: "a party invite",
			type: "party.invite",
		});
	};

	test("Activity off: no likes, but rewards and party invites stay", async () => {
		const userId = await subscriber(["activity"]);
		await fill(userId);
		expect(await digestAt(userId, "2026-12-02T08:00:00Z")).toEqual([
			{ category: "forum", count: 1, items: ["a reply"] },
			{ category: "team", count: 1, items: ["a party invite"] },
			{ category: "items", count: 1, items: ["a medal"] },
		]);
	});

	test("Forum, Items and Team off: only the like is left", async () => {
		const userId = await subscriber(["forum", "items", "team"]);
		await fill(userId);
		expect(await digestAt(userId, "2026-12-02T08:00:00Z")).toEqual([
			{ category: "activity", count: 1, items: ["a reaction"] },
		]);
	});
});

test("a banned player gets no digest", async () => {
	const userId = await subscriber();
	await UserModel.create({
		_id: new mongoose.Types.ObjectId(userId),
		banned: true,
		email: "banned@example.test",
		name: "Banned",
	});
	await sale(userId, "2026-12-01T20:00:00Z", "first");
	expect(await digestAt(userId, "2026-12-02T08:00:00Z")).toBeNull();
});

test("a digest that fails does not keep back the others (#6140)", async () => {
	const users = [await subscriber(), await subscriber()];
	for (const userId of users) {
		// biome-ignore lint/performance/noAwaitInLoops: two players
		await sale(userId, "2026-12-01T20:00:00Z", "first");
	}
	const now = new Date("2026-12-02T08:00:00Z");
	const armed = failOnCall(EmailOutboxModel, "create");
	try {
		await expect(sendDailyDigests({ now })).rejects.toThrow(
			"1 daily digests could not be queued"
		);
	} finally {
		armed.restore();
	}
	expect(await EmailOutboxModel.countDocuments()).toBe(1);
	expect(await sendDailyDigests({ now })).toMatchObject({ queued: 1 });
	const mails = await EmailOutboxModel.find().lean();
	expect(mails.map((mail) => String(mail.userId)).sort()).toEqual(users.sort());
});

test("a name's colour tags stay out of the mail", async () => {
	const userId = await subscriber();
	await sale(
		userId,
		"2026-12-01T20:00:00Z",
		"<#ef8141> Ann bought item #123456"
	);
	expect(messages(await digestAt(userId, "2026-12-02T08:00:00Z"))).toEqual([
		"Ann bought item #123456",
	]);
});

describe("the line of a notification", () => {
	const lineOf = async (title: string, message: string) => {
		const userId = await subscriber();
		await tell(userId, "2026-12-01T20:00:00Z", {
			category: "items",
			message,
			title,
			type: "gift.received",
		});
		return messages(await digestAt(userId, "2026-12-02T08:00:00Z"));
	};

	test("has the title too, where a present names its sender", async () => {
		expect(
			await lineOf(
				"You have a present from <#ef8141>Ann",
				"It is in your inventory."
			)
		).toEqual(["You have a present from Ann: It is in your inventory."]);
	});

	test("a long one is cut with a sign of it", async () => {
		const [line] = (await lineOf("New Reply", "a".repeat(400))) ?? [];
		expect(line).toHaveLength(200);
		expect(line?.startsWith("New Reply: aaa")).toBe(true);
		expect(line?.endsWith("a…")).toBe(true);
	});
});

describe("two digests in a row", () => {
	test("a late one is not repeated the next morning", async () => {
		const userId = await subscriber();
		expect(await digestAt(userId, "2026-12-02T08:00:00Z")).toBeNull();
		await sale(userId, "2026-12-02T10:00:00Z", "first");
		expect(messages(await digestAt(userId, "2026-12-02T10:15:00Z"))).toEqual([
			"first",
		]);
		expect(await digestAt(userId, "2026-12-03T08:00:00Z")).toBeNull();
		await sale(userId, "2026-12-03T08:05:00Z", "second");
		expect(messages(await digestAt(userId, "2026-12-03T08:15:00Z"))).toEqual([
			"second",
		]);
	});

	test("a late one has what came right after the one before", async () => {
		const userId = await subscriber();
		await sale(userId, "2026-12-01T20:00:00Z", "first");
		expect(messages(await digestAt(userId, "2026-12-02T08:00:00Z"))).toEqual([
			"first",
		]);
		await sale(userId, "2026-12-02T08:30:00Z", "second");
		expect(messages(await digestAt(userId, "2026-12-03T10:00:00Z"))).toEqual([
			"second",
		]);
	});

	test("without one the day before, or after a failed one: the last 24 hours", async () => {
		const userId = await subscriber();
		await sale(userId, "2026-12-01T07:00:00Z", "too old");
		await sale(userId, "2026-12-02T09:00:00Z", "first");
		expect(messages(await digestAt(userId, "2026-12-02T10:00:00Z"))).toEqual([
			"first",
		]);
		await EmailOutboxModel.updateMany({}, { $set: { status: "failed" } });
		expect(messages(await digestAt(userId, "2026-12-03T08:00:00Z"))).toEqual([
			"first",
		]);
	});
});
