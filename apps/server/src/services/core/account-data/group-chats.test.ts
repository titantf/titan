// What account deletion and the export do with guild and group chats (#1964):
// the player leaves every group first, so each goes on under a new owner, and
// an export holds nothing another player wrote.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { GroupChatMemberModel, GroupChatModel, GroupMessageModel, mongoose } =
	await import("@hype/db");
const { auth } = await import("../../../services");
const { ACCOUNT_DELETION_WAIT_DAYS } = await import(
	"@hype/contracts/account-data"
);
const { createProfileUser } = await import("../../../testing/session-users");
const { createGroup } = await import("../../social/groups/manage");
const { sendGroupMessage } = await import("../../social/groups/send");
const { exportFilter } = await import("./export-filter");
const { accountPlans } = await import("./policy");
const { requestDeletion, runDueDeletions } = await import("./requests");

setDefaultTimeout(60_000);

const DAY_MS = 86_400_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);

let seq = 0;
async function makeUser() {
	seq += 1;
	const steamId = String(76_561_198_640_000_000n + BigInt(seq));
	return await createProfileUser(
		{ auth },
		{ name: `grouper-${seq}`, role: "user", steamId }
	);
}

async function deleteAccount(user: { id: string; steamId: string }) {
	const requestedAt = new Date();
	await requestDeletion(
		{ steamId: user.steamId, userId: user.id },
		requestedAt
	);
	const now = new Date(
		requestedAt.getTime() + (ACCOUNT_DELETION_WAIT_DAYS + 1) * DAY_MS
	);
	return await runDueDeletions({
		alert: () => Promise.resolve(),
		log: () => undefined,
		now,
		secret: "test-deletion-record-secret-0123456789",
	});
}

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a deleted account", () => {
	test("leaves its groups to the others, without its messages", async () => {
		const [user, other] = [await makeUser(), await makeUser()];
		const shared = await createGroup(oid(user.id), {
			name: "Shared",
			players: [other.steamId],
		});
		await sendGroupMessage(oid(user.id), shared.id, "from the deleted one");
		await sendGroupMessage(oid(other.id), shared.id, "from the other");
		// Nobody else ever joined this one.
		const alone = await createGroup(oid(user.id), {
			name: "Alone",
			players: ["76561198000000009"],
		});
		await sendGroupMessage(oid(user.id), alone.id, "to nobody");

		expect((await deleteAccount(user)).done).toBe(1);
		const left = await GroupChatModel.find({}).lean();
		expect(left.map((row) => String(row._id))).toEqual([shared.id]);
		expect(String(left[0]?.ownerId)).toBe(other.id);
		expect(left[0]?.memberCount).toBe(1);
		const members = await GroupChatMemberModel.find({}).lean();
		expect(members.map((row) => String(row.userId))).toEqual([other.id]);
		const messages = await GroupMessageModel.find({}).lean();
		expect(messages.map((row) => row.text)).toEqual(["from the other"]);
	});
});

describe("an export", () => {
	test("reads only the player's own rows of a chat", () => {
		const subject = {
			steamId: "76561198000000001",
			userId: new mongoose.Types.ObjectId(),
		};
		const paths = (collection: string) => {
			const plan = accountPlans().find((p) => p.collection === collection);
			const filter = plan && exportFilter(plan, subject);
			return ((filter?.$or ?? []) as object[]).flatMap(Object.keys);
		};
		expect(paths("group_chat_messages")).toEqual(["senderId"]);
		expect(paths("group_chat_members")).toEqual(["userId"]);
		expect(paths("group_chat_reads")).toEqual(["userId"]);
		expect(paths("group_chat_invites")).toEqual(["userId"]);
	});
});
