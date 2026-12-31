// Staff delete a submission or a vote: its creator hears why, once (#4227).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase } from "../../testing/db";
import { db, makeUser, submitSound } from "../../testing/workshop-designer";
import { deleteSubmission } from "./submissions";
import { acceptVote, closeVote, deleteVote } from "./votes";

const { mongoose, NotificationModel, VoteModel, WorkshopSubmissionModel } = db;

const REASON = "copied from another server";

/** What the player was told about a removal. */
async function told(userId: string) {
	const rows = await NotificationModel.find({
		recipientId: userId,
		type: { $in: ["vote.removed", "workshop.removed"] },
	}).lean();
	return rows.map(({ message, payload, type }) => ({ message, payload, type }));
}

async function user(role = "user") {
	const { id, steamId } = await makeUser(role);
	return { id, role, steamId };
}

async function voteOf(userId: string, extra: Record<string, unknown> = {}) {
	const vote = await VoteModel.create({
		title: "Best map?",
		userId,
		...extra,
	});
	return String(vote._id);
}

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("staff delete what a player made", () => {
	test("the creator of a submission hears why, once", async () => {
		const author = await makeUser();
		const mod = await user("mod");
		const { submissionId } = await submitSound(author);
		const doc = await WorkshopSubmissionModel.findById(submissionId).lean();

		await deleteSubmission(mod, submissionId, REASON);
		await deleteSubmission(mod, submissionId, "again");
		expect(await told(author.id)).toEqual([
			{
				message: `Your workshop submission "${doc?.title}" was removed by a moderator. (Reason: ${REASON})`,
				payload: { href: "/workshop/mine" },
				type: "workshop.removed",
			},
		]);
	});

	test("the creator of a vote hears why, once", async () => {
		const author = await user();
		const mod = await user("mod");
		const id = await voteOf(author.id);

		await deleteVote(mod, id, REASON, false);
		await deleteVote(mod, id, "again", false);
		expect(await told(author.id)).toEqual([
			{
				message: `Your vote "Best map?" was removed by a moderator. (Reason: ${REASON})`,
				payload: { href: "/forum/votes/mine" },
				type: "vote.removed",
			},
		]);
	});

	test("the title of an old vote reads as on its page in every notice", async () => {
		const author = await user();
		const mod = await user("mod");
		const id = await voteOf(author.id, {
			legacyId: 7,
			title: String.raw`Bring back the Beggar\'s Bazooka?`,
		});

		await acceptVote(mod, id);
		await closeVote(mod, id, REASON);
		await deleteVote(mod, id, REASON, false);
		const rows = await NotificationModel.find({
			recipientId: author.id,
			type: { $in: ["vote.accepted", "vote.closed", "vote.removed"] },
		})
			.sort("_id")
			.lean();
		const title = `"Bring back the Beggar's Bazooka?"`;
		expect(rows.map((row) => row.message)).toEqual([
			`Vote #7 ${title} has been reviewed and accepted by a moderator. Thank you for contributing to the community!`,
			`Vote #7 ${title} has been closed by a moderator. (Reason: ${REASON})`,
			`Your vote ${title} was removed by a moderator. (Reason: ${REASON})`,
		]);
	});

	test("without a reason the message has none", async () => {
		const author = await user();
		await deleteVote(await user("mod"), await voteOf(author.id), "", false);
		const [notice] = await told(author.id);
		expect(notice?.message).toBe(
			'Your vote "Best map?" was removed by a moderator.'
		);
	});

	test("who deletes their own hears nothing", async () => {
		const author = await user();
		await deleteVote(author, await voteOf(author.id), "typo", false);
		expect(await told(author.id)).toEqual([]);
	});
});
