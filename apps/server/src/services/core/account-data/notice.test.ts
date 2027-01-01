// The "your account was deleted" notice (#205), against MongoDB: the first
// run saves the verified email and the linked Discord account before the
// account is erased, the finished run queues the email and the Discord DM,
// and the record keeps neither contact.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.USESEND_URL = "https://send.example.test/";
process.env.USESEND_API_KEY = "us_test_key";
process.env.EMAIL_FROM = "titan <no-reply@example.test>";

const {
	AccountDeletionModel,
	AccountModel,
	EmailAddressModel,
	EmailOutboxModel,
	mongoose,
	ProfileModel,
	SupportRelayModel,
} = await import("@hype/db");
const { auth } = await import("../../../services");
const { ACCOUNT_DELETION_WAIT_DAYS } = await import(
	"@hype/contracts/account-data"
);
const { createProfileUser } = await import("../../../testing/session-users");
const { enqueueEmail } = await import("../../email/outbox");
const { registerEmailEnqueue } = await import("../../email/queue");
const { claimRelays } = await import("../../support/relays");
const { requestDeletion, runDueDeletions } = await import("./requests");
const { discordNoticeText, saveNoticeContacts } = await import("./notice");

const DAY_MS = 86_400_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);

let seq = 0;
async function makeUser({
	discordId = null as string | null,
	email = null as string | null,
} = {}) {
	seq += 1;
	const steamId = String(76_561_198_640_000_000n + BigInt(seq));
	const user = await createProfileUser(
		{ auth },
		{ name: `leaver-${seq}`, role: "user", steamId }
	);
	if (email) {
		await ProfileModel.updateOne(
			{ userId: oid(user.id) },
			{ $set: { contactEmail: email } }
		);
		await EmailAddressModel.create({
			address: email,
			optOut: [],
			userId: user.id,
			verifiedAt: new Date(),
		});
	}
	if (discordId) {
		await AccountModel.collection.insertOne({
			accountId: discordId,
			createdAt: new Date(),
			providerId: "discord",
			updatedAt: new Date(),
			userId: oid(user.id),
		});
	}
	return user;
}
type User = Awaited<ReturnType<typeof makeUser>>;

const request = (user: User, at: Date) =>
	requestDeletion({ steamId: user.steamId, userId: user.id }, at);

const runCtx = (now: Date) => ({
	alert: () => Promise.resolve(),
	log: () => undefined,
	now,
	secret: "test-deletion-record-secret-0123456789",
});

const due = (at: Date) =>
	new Date(at.getTime() + (ACCOUNT_DELETION_WAIT_DAYS + 1) * DAY_MS);

beforeAll(async () => {
	await resetTestDatabase();
	registerEmailEnqueue(enqueueEmail);
});

beforeEach(async () => {
	await Promise.all([
		AccountDeletionModel.deleteMany({}),
		EmailOutboxModel.deleteMany({}),
		SupportRelayModel.deleteMany({}),
	]);
});

afterAll(async () => {
	registerEmailEnqueue(null);
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("deletion notice", () => {
	test("a finished run emails and DMs the player, and keeps neither contact", async () => {
		const user = await makeUser({
			discordId: "123456789012345678",
			email: "leaver@example.test",
		});
		const at = new Date();
		const pending = await request(user, at);
		// A staff answer that still waits does not go out after the deletion.
		await SupportRelayModel.create({
			channel: "discord",
			target: "123456789012345678",
			text: "Staff replied",
			ticketNumber: 1,
		});
		const outcome = await runDueDeletions(runCtx(due(at)));
		expect(outcome.done).toBe(1);

		const mail = await EmailOutboxModel.findOne({
			kind: "account-deleted",
		}).lean();
		expect(mail?.to).toBe("leaver@example.test");
		expect(mail?.idempotencyKey).toBe(`account-deleted:${pending.id}`);
		expect(Date.parse(String(mail?.data?.deletedAt))).not.toBeNaN();

		const relays = await claimRelays("discord");
		expect(relays).toHaveLength(1);
		expect(relays[0]?.target).toBe("123456789012345678");
		expect(relays[0]?.ticket).toBe(0);
		expect(relays[0]?.text).toContain(
			"Your Titan account (titan.tf) was deleted"
		);

		const record = await AccountDeletionModel.findById(pending.id).lean();
		expect(record?.status).toBe("done");
		expect(record?.noticeEmail).toBeNull();
		expect(record?.noticeDiscordId).toBeNull();
		expect(record?.userId).toBeNull();
	});

	test("the notice is queued while the record can still run again (#6676)", async () => {
		const user = await makeUser({ email: "stopped@example.test" });
		const at = new Date();
		const pending = await request(user, at);
		let during: { noticeEmail?: string | null; status?: string } | null = null;
		registerEmailEnqueue(async (input) => {
			during = await AccountDeletionModel.findById(pending.id).lean();
			return await enqueueEmail(input);
		});
		try {
			expect((await runDueDeletions(runCtx(due(at)))).done).toBe(1);
		} finally {
			registerEmailEnqueue(enqueueEmail);
		}
		expect(during).toMatchObject({
			noticeEmail: "stopped@example.test",
			status: "running",
		});
	});

	test("no verified email and no Discord: the run finishes with no notice", async () => {
		const user = await makeUser();
		const at = new Date();
		await request(user, at);
		expect((await runDueDeletions(runCtx(due(at)))).done).toBe(1);
		expect(await EmailOutboxModel.countDocuments({})).toBe(0);
		expect(await SupportRelayModel.countDocuments({})).toBe(0);
	});

	test("contacts saved by the first run survive a retry after they were erased", async () => {
		const user = await makeUser({
			discordId: "223456789012345678",
			email: "retry@example.test",
		});
		const pending = await request(user, new Date());
		const row = await AccountDeletionModel.findById(pending.id).lean();
		if (!row) {
			throw new Error("no deletion row");
		}
		const first = await saveNoticeContacts(row, new Date());
		expect(first).toEqual({
			discordId: "223456789012345678",
			email: "retry@example.test",
		});
		// The first run erased them before it stopped part-way.
		await EmailAddressModel.deleteMany({ userId: user.id });
		await AccountModel.collection.deleteMany({ userId: oid(user.id) });
		const again = await AccountDeletionModel.findById(pending.id).lean();
		if (!again) {
			throw new Error("no deletion row");
		}
		expect(await saveNoticeContacts(again, new Date())).toEqual(first);
	});

	test("the Discord text names the day and what is kept", () => {
		const text = discordNoticeText(new Date("2026-12-25T03:00:00Z"));
		expect(text).toContain("25 December 2026 (UTC)");
		expect(text).toContain("We keep payment and coin records, bans");
		expect(text).not.toContain("**");
	});
});
