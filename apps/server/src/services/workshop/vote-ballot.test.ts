// bun test apps/server/src/services/workshop/vote-ballot.test.ts
// A ballot at the same moment as an edit or a close of the vote (#4852): it
// counts for an answer that is still there, or it is refused and costs nothing.
import { beforeEach, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
	InventoryItemModel,
	mongoose,
	StoreItemModel,
	VOTING_TICKET_LEGACY_ITEM_ID,
	VoteModel,
	VoteOptionModel,
	VoteResultModel,
} from "@hype/db";

import {
	clearCollections,
	codeOf,
	makeUser,
	setupTestDb,
	type TestUser,
} from "../casino/test-helpers";
import { addBallots, player, seedVote, staffer } from "./vote-bet.fixtures";
import { castVote, updateVote } from "./votes";

setupTestDb("vote-ballot");
beforeEach(clearCollections);

const answersOf = async (voteId: string) =>
	(await VoteOptionModel.find({ voteId }).lean()).map((row) => String(row._id));

async function giveTickets(user: TestUser, quantity: number) {
	const ticket = await StoreItemModel.create({
		legacyId: VOTING_TICKET_LEGACY_ITEM_ID,
		name: "Voting Ticket",
	});
	await InventoryItemModel.create({
		itemId: ticket._id,
		quantity,
		steamId: user.steamId,
		userId: user.userId,
	});
}

/** Runs `ballot` while `change` is not committed yet, then commits it. */
async function castDuring(
	change: (session: mongoose.ClientSession) => Promise<void>,
	ballot: () => Promise<unknown>
): Promise<string> {
	const session = await mongoose.startSession();
	try {
		session.startTransaction();
		await change(session);
		const code = codeOf(ballot());
		await Promise.race([code, sleep(300)]);
		await session.commitTransaction();
		return await code;
	} finally {
		await session.endSession();
	}
}

test("a ballot for an answer that an edit replaces is refused, and the player can vote again", async () => {
	const vote = await seedVote({}, false);
	const ann = await makeUser();
	const code = await castDuring(
		async (session) => {
			await VoteModel.updateOne(
				{ _id: vote.id },
				{ $set: { title: "Which mode?" } },
				{ session }
			);
			await VoteOptionModel.deleteMany({ voteId: vote.id }, { session });
			await VoteOptionModel.insertMany(
				["D", "E"].map((text, position) => ({
					position,
					text,
					voteId: vote.id,
				})),
				{ session }
			);
		},
		() => castVote(player(ann), vote.id, { optionIds: [vote.a], ticket: false })
	);
	expect(code).toBe("INVALID_OPTION");
	expect(await VoteResultModel.countDocuments({ voteId: vote.id })).toBe(0);

	const [first = ""] = await answersOf(vote.id);
	await castVote(player(ann), vote.id, { optionIds: [first], ticket: false });
	expect(await VoteResultModel.countDocuments({ voteId: vote.id })).toBe(1);
});

test("tickets are not used up on a vote that closes at that moment", async () => {
	const vote = await seedVote({ allowVotingTickets: true }, false);
	const ann = await makeUser();
	await giveTickets(ann, 3);
	const code = await castDuring(
		async (session) => {
			await VoteModel.updateOne(
				{ _id: vote.id },
				{ $set: { result: "closed" } },
				{ session }
			);
		},
		() => castVote(player(ann), vote.id, { optionIds: [vote.a], ticket: true })
	);
	expect(code).toBe("VOTE_CLOSED");
	expect(await VoteResultModel.countDocuments({ voteId: vote.id })).toBe(0);
	const stack = await InventoryItemModel.findOne({ userId: ann.userId }).lean();
	expect(stack?.quantity).toBe(3);
});

test("an edit and a ballot together: only the first of them counts", async () => {
	for (let round = 0; round < 5; round += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one round after the other
		const [vote, ann] = await Promise.all([seedVote({}, false), makeUser()]);
		const [edited] = await Promise.all([
			codeOf(
				updateVote(staffer(), vote.id, {
					allowMultiple: false,
					allowVotingTickets: false,
					banner: "",
					description: "",
					endsAt: vote.endsAt,
					options: ["D", "E"],
					tags: [],
					title: "Which mode?",
				})
			),
			codeOf(
				castVote(player(ann), vote.id, { optionIds: [vote.a], ticket: false })
			),
		]);
		const answers = await answersOf(vote.id);
		const ballots = await VoteResultModel.find({ voteId: vote.id }).lean();
		expect(
			ballots.every((ballot) => answers.includes(String(ballot.optionId)))
		).toBe(true);
		// A ballot that was first keeps the options as they are (#5930).
		expect(edited).toBe(ballots.length > 0 ? "OPTIONS_LOCKED" : "OK");
	}
});

test("new options after the first ballot are refused, not dropped (#5930)", async () => {
	const vote = await seedVote({}, false);
	const edit = (title: string, options: string[]) =>
		codeOf(
			updateVote(staffer(), vote.id, {
				allowMultiple: false,
				allowVotingTickets: false,
				banner: "",
				description: "",
				endsAt: vote.endsAt,
				options,
				tags: [],
				title,
			})
		);
	await addBallots(vote.id, vote.a, 1);
	expect(await edit("Which mode?", ["A", "B", "D"])).toBe("OPTIONS_LOCKED");
	expect(await edit("Which mode?", ["A", "B"])).toBe("OPTIONS_LOCKED");
	expect((await VoteModel.findById(vote.id).lean())?.title).toBe("Which map?");
	expect(await edit("Which mode?", ["A", " B ", "C"])).toBe("OK");
	expect(await edit("Which one?", [])).toBe("OK");
	expect((await VoteModel.findById(vote.id).lean())?.title).toBe("Which one?");
	expect(await answersOf(vote.id)).toEqual([vote.a, vote.b, vote.c]);
});

test("many players vote at the same moment and every ballot counts", async () => {
	const vote = await seedVote({}, false);
	const users = await Promise.all(Array.from({ length: 8 }, () => makeUser()));
	const codes = await Promise.all(
		users.map((user) =>
			codeOf(
				castVote(player(user), vote.id, { optionIds: [vote.b], ticket: false })
			)
		)
	);
	expect(codes).toEqual(users.map(() => "OK"));
	expect(await VoteResultModel.countDocuments({ voteId: vote.id })).toBe(8);
});
