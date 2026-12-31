// A code or sign-in link that ran out while useSend was away: it is given up
// on, not mailed as if it still worked.
//   cd apps/server && bun test src/services/email/expired-codes.test.ts
import { beforeEach, expect, test } from "bun:test";

process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const { EmailOutboxModel } = await import("@hype/db");
const { makeUser, setupTestDb } = await import("../commerce/test-helpers");
const { dispatchEmails, enqueueEmail } = await import("./outbox");

setupTestDb("email-expired-codes");

beforeEach(async () => {
	await EmailOutboxModel.deleteMany({});
});

/** Queue a code that works for 15 minutes, asked for `minutesAgo`. */
async function code(to: string, minutesAgo: number) {
	const idempotencyKey = `verify-address:${to}`;
	await enqueueEmail({
		data: { code: "482913", expiresInMinutes: 15 },
		idempotencyKey,
		kind: "verify-address",
		to,
		userId: String(await makeUser()),
	});
	// Straight to the collection: Mongoose does not change `createdAt`.
	await EmailOutboxModel.collection.updateOne(
		{ idempotencyKey },
		{ $set: { createdAt: new Date(Date.now() - minutesAgo * 60_000) } }
	);
}

test("a code that ran out is not mailed, one that works still is", async () => {
	await code("late@example.test", 21);
	await code("in-time@example.test", 6);
	const sentTo: unknown[] = [];
	const fetchImpl = ((_url: string | URL, init?: RequestInit) => {
		sentTo.push(JSON.parse(String(init?.body)).to);
		return Promise.resolve(Response.json({ emailId: "x" }));
	}) as typeof fetch;

	expect(await dispatchEmails({ fetchImpl })).toEqual({
		failed: 1,
		retried: 0,
		sent: 1,
	});
	expect(sentTo).toEqual(["in-time@example.test"]);
	const late = await EmailOutboxModel.findOne({ to: "late@example.test" })
		.orFail()
		.lean();
	expect(late.status).toBe("failed");
	expect(late.lastError).toBe("code or link expired");
});
