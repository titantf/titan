// bun test apps/server/src/services/workshop
// Runs against the local replica set (transactions) in a throwaway database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { parseNameDye } from "@hype/contracts/name-tags";
import {
	createDb,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	VOTING_TICKET_LEGACY_ITEM_ID,
	VoteModel,
	VoteOptionModel,
	VoteResultModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { Actor, ObjectId } from "./common";
import { deriveItemFunction, ratingSummary } from "./submission-rules";
import type { SubmissionInput } from "./submissions";
import { createSubmission, rateSubmission } from "./submissions";
import { countVotingTickets } from "./tickets";
import { getVoteDetail, listVotes } from "./vote-queries";
import { percentOf, rollPayout, summarizeTally } from "./vote-rules";
import type { VoteInput } from "./votes";
import { castVote, closeVote, createVote } from "./votes";

const DATABASE_URL = SERVER_TEST_DB_URL;

let ticketItemId: ObjectId;

async function makeUser(
	opts: { credits?: number; gems?: number; tickets?: number } = {}
): Promise<Actor> {
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(
		76_561_198_000_000_000n + BigInt(Math.floor(Math.random() * 1e9))
	);
	await ProfileModel.create({
		credits: opts.credits ?? 0,
		gems: opts.gems ?? 0,
		name: "tester",
		steamId,
		userId,
	});
	if (opts.tickets) {
		await InventoryItemModel.create({
			itemId: ticketItemId,
			quantity: opts.tickets,
			steamId,
			userId,
		});
	}
	return { id: String(userId), role: "user", steamId };
}

const voteInput = (over: Partial<VoteInput> = {}): VoteInput => ({
	allowMultiple: false,
	allowVotingTickets: true,
	banner: "",
	description: "desc",
	endsAt: null,
	options: ["A", "B", "C"],
	tags: ["x"],
	title: "Question?",
	...over,
});

/** Insert a vote directly (bypassing the ticket cost) for ballot tests. */
async function seedVote(over: Record<string, unknown> = {}) {
	const owner = new mongoose.Types.ObjectId();
	const vote = await VoteModel.create({
		allowMultiple: false,
		allowVotingTickets: true,
		title: "Seeded",
		userId: owner,
		...over,
	});
	const options = await VoteOptionModel.insertMany(
		["A", "B", "C"].map((text, position) => ({
			position,
			text,
			voteId: vote._id,
		}))
	);
	return { options: options.map((o) => String(o._id)), vote };
}

beforeAll(async () => {
	await createDb({ DATABASE_URL, NODE_ENV: "test" });
	await resetTestDatabase();
	const ticket = await StoreItemModel.create({
		legacyId: VOTING_TICKET_LEGACY_ITEM_ID,
		name: "Voting Ticket",
	});
	ticketItemId = ticket._id;
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all([
		VoteModel.deleteMany({}),
		VoteOptionModel.deleteMany({}),
		VoteResultModel.deleteMany({}),
	]);
});

describe("pure rules", () => {
	test("rollPayout uses a 10-cent grid within [min, max]", () => {
		expect(rollPayout(0, 0)).toBe(0);
		expect(rollPayout(500, 0)).toBe(0);
		expect(rollPayout(100, 100)).toBe(100);
		// rng receives dimes [lo, hi + 1)
		expect(rollPayout(50, 120, (lo) => lo)).toBe(50);
		expect(rollPayout(50, 120, (_lo, hi) => hi - 1)).toBe(120);
		for (let i = 0; i < 200; i += 1) {
			const p = rollPayout(10, 250);
			expect(p % 10).toBe(0);
			expect(p).toBeGreaterThanOrEqual(10);
			expect(p).toBeLessThanOrEqual(250);
		}
	});

	test("percentOf rounds to 2 decimals", () => {
		expect(percentOf(1, 3)).toBe(33.33);
		expect(percentOf(0, 0)).toBe(0);
	});

	test("ratingSummary needs > 5 ratings and lights stars at >0/20/40/60/80", () => {
		expect(ratingSummary(5, 0)).toMatchObject({ enough: false, stars: 0 });
		expect(ratingSummary(6, 0)).toMatchObject({ percentage: 100, stars: 5 });
		expect(ratingSummary(3, 3)).toMatchObject({ percentage: 50, stars: 3 });
		expect(ratingSummary(1, 5).stars).toBe(1);
	});

	test("deriveItemFunction", () => {
		expect(deriveItemFunction("Name Tag", { nametagColor: "ff0000" })).toBe(
			"ff0000"
		);
		// RED first, the order titan-chat and titan-items read (parseNameDye).
		const dye = deriveItemFunction("Name Dye", {
			namedyeBlu: "0000ff",
			namedyeRed: "ff0000",
		});
		expect(dye).toBe("ff0000,0000ff");
		expect(parseNameDye(dye)).toEqual({ blu: "0000ff", red: "ff0000" });
		expect(deriveItemFunction("Chat Dye", { chatdyeColor: "00ff00" })).toBe(
			"00ff00"
		);
		expect(deriveItemFunction("Battle Call", { nametagColor: "ff0000" })).toBe(
			""
		);
	});
});

describe("vote creation (costs 1 voting ticket)", () => {
	test("N parallel creations with one ticket → exactly one vote", async () => {
		const actor = await makeUser({ tickets: 1 });
		const results = await Promise.allSettled(
			Array.from({ length: 8 }, () => createVote(actor, voteInput()))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(
			await VoteModel.countDocuments({
				userId: new mongoose.Types.ObjectId(actor.id),
			})
		).toBe(1);
		expect(await countVotingTickets(actor.id)).toBe(0);
		expect(await VoteOptionModel.countDocuments({})).toBe(3);
	});

	test("same requestId is idempotent (double click)", async () => {
		const actor = await makeUser({ tickets: 2 });
		const requestId = crypto.randomUUID();
		const [a, b] = await Promise.all([
			createVote(actor, voteInput(), requestId),
			createVote(actor, voteInput(), requestId),
		]);
		expect(a.id).toBe(b.id);
		expect(await countVotingTickets(actor.id)).toBe(1);
	});

	test("no ticket → rejected, nothing written", async () => {
		const actor = await makeUser();
		await expect(createVote(actor, voteInput())).rejects.toThrow();
		expect(await VoteModel.countDocuments({})).toBe(0);
	});

	test("non-root cannot set rewards, non-mod cannot feature", async () => {
		const actor = await makeUser({ tickets: 1 });
		const { id } = await createVote(
			actor,
			voteInput({ maxReward: 10_000, minReward: 100, official: true })
		);
		const vote = await VoteModel.findById(id).lean();
		expect(vote?.maxReward).toBe(0);
		expect(vote?.official).toBe(false);
	});
});

describe("casting votes", () => {
	test("N parallel normal votes → one ballot, one payout", async () => {
		const { vote, options } = await seedVote({
			maxReward: 100,
			minReward: 100,
		});
		const voter = await makeUser();
		const results = await Promise.allSettled(
			Array.from({ length: 8 }, () =>
				castVote(voter, String(vote._id), {
					optionIds: [options[0] as string],
					ticket: false,
				})
			)
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await VoteResultModel.countDocuments({ voteId: vote._id })).toBe(1);
		const profile = await ProfileModel.findOne({
			userId: new mongoose.Types.ObjectId(voter.id),
		}).lean();
		expect(profile?.credits).toBe(100);
	});

	test("single choice keeps only the first option; foreign options rejected", async () => {
		const { vote, options } = await seedVote();
		const voter = await makeUser();
		await castVote(voter, String(vote._id), {
			optionIds: [options[1] as string, options[2] as string],
			ticket: false,
		});
		const rows = await VoteResultModel.find({ voteId: vote._id }).lean();
		expect(rows).toHaveLength(1);
		expect(String(rows[0]?.optionId)).toBe(options[1] as string);

		const other = await makeUser();
		await expect(
			castVote(other, String(vote._id), {
				optionIds: [String(new mongoose.Types.ObjectId())],
				ticket: false,
			})
		).rejects.toThrow("Invalid option");
	});

	test("ticket votes cost one ticket per option, pay nothing, are race-safe", async () => {
		const { vote, options } = await seedVote({
			allowMultiple: true,
			maxReward: 500,
			minReward: 500,
		});
		const voter = await makeUser({ tickets: 2 });
		await expect(
			castVote(voter, String(vote._id), { optionIds: options, ticket: true })
		).rejects.toThrow();
		expect(await countVotingTickets(voter.id)).toBe(2);

		const results = await Promise.allSettled(
			Array.from({ length: 6 }, () =>
				castVote(voter, String(vote._id), {
					optionIds: options.slice(0, 2),
					ticket: true,
				})
			)
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await countVotingTickets(voter.id)).toBe(0);
		const rows = await VoteResultModel.find({ voteId: vote._id }).lean();
		expect(rows).toHaveLength(2);
		expect(rows.every((r) => r.votingTicket && r.reward === 0)).toBe(true);
		const profile = await ProfileModel.findOne({
			userId: new mongoose.Types.ObjectId(voter.id),
		}).lean();
		expect(profile?.credits).toBe(0);
	});

	test("closed or expired votes reject ballots", async () => {
		const { vote, options } = await seedVote({
			endsAt: new Date(Date.now() - 1000),
		});
		const voter = await makeUser();
		await expect(
			castVote(voter, String(vote._id), {
				optionIds: [options[0] as string],
				ticket: false,
			})
		).rejects.toThrow("closed");

		const seeded = await seedVote();
		const owner: Actor = {
			id: String(seeded.vote.userId),
			role: "user",
			steamId: null,
		};
		await closeVote(owner, String(seeded.vote._id), "done");
		await expect(
			castVote(voter, String(seeded.vote._id), {
				optionIds: [seeded.options[0] as string],
				ticket: false,
			})
		).rejects.toThrow("closed");
	});

	test("strangers cannot close someone else's vote", async () => {
		const { vote } = await seedVote();
		const stranger = await makeUser();
		await expect(closeVote(stranger, String(vote._id), "x")).rejects.toThrow(
			"Forbidden"
		);
	});
});

describe("tallies (aggregated in MongoDB)", () => {
	test("summarizeTally: counts, totals incl. orphan rows, first-position winner", () => {
		const t = summarizeTally(
			[
				{ id: "b", position: 1 },
				{ id: "a", position: 0 },
			],
			[
				{ n: 2, optionId: "a", ticket: false },
				{ n: 2, optionId: "b", ticket: false },
				{ n: 5, optionId: "b", ticket: true },
				{ n: 1, optionId: "gone", ticket: false },
			]
		);
		expect(t.votes).toBe(5);
		expect(t.tickets).toBe(5);
		expect(t.counts.get("b")).toEqual({ count: 2, tickets: 5 });
		expect(t.winnerId).toBe("a");
		expect(summarizeTally([{ id: "a", position: 0 }], []).winnerId).toBeNull();
	});

	test("board and detail report per-option tallies and the viewer's response", async () => {
		const { vote, options } = await seedVote({ allowMultiple: true });
		const [a, b] = options as [string, string];
		const voters = await Promise.all([makeUser(), makeUser(), makeUser()]);
		const ticketer = await makeUser({ tickets: 2 });
		await castVote(voters[0] as Actor, String(vote._id), {
			optionIds: [a, b],
			ticket: false,
		});
		await castVote(voters[1] as Actor, String(vote._id), {
			optionIds: [a],
			ticket: false,
		});
		await castVote(ticketer, String(vote._id), {
			optionIds: [b, a],
			ticket: true,
		});

		const board = await listVotes(voters[0] as Actor);
		const card = board.open.find((c) => c.id === String(vote._id));
		expect(card?.responded).toBe(true);
		expect(card?.votes).toBe(3);
		expect(card?.votingTickets).toBe(2);
		expect(card?.distribution?.find((d) => d.optionId === a)).toMatchObject({
			percentage: 66.67,
			winner: true,
		});
		// The ticket-only voter has not "responded" and sees no distribution.
		const other = (await listVotes(ticketer)).open.find(
			(c) => c.id === String(vote._id)
		);
		expect(other?.responded).toBe(false);
		expect(other?.distribution).toBeNull();

		const detail = await getVoteDetail(String(vote._id), voters[0] as Actor, {
			countView: false,
		});
		expect(detail.stats).toMatchObject({
			uniqueVoters: 3,
			votes: 3,
			votingTickets: 2,
		});
		expect(detail.me?.votedFor.sort()).toEqual(["A", "B"]);
		expect(detail.results?.find((r) => r.optionId === b)).toMatchObject({
			count: 1,
			ticketCount: 1,
		});
		const hidden = await getVoteDetail(String(vote._id), voters[2] as Actor, {
			countView: false,
		});
		expect(hidden.resultsHidden).toBe(true);
		expect(hidden.results).toBeNull();
	});
});

describe("workshop submissions", () => {
	const input: SubmissionInput = {
		creator: true,
		description: "hello",
		file: "",
		itemDescription: "",
		itemImage: "",
		itemName: "Tag",
		itemPrice: 150,
		itemRarity: "Rare",
		itemType: "Name Tag",
		mapTypes: [],
		missionTypes: [],
		nametagColor: "ff0000",
		screenshots: [{ description: "", title: "s", url: "https://x.test/a.png" }],
		source: "",
		tags: ["a"],
		thumbnail: "",
		title: "My Tag",
		type: "Item",
		weaponClass: [],
		weaponDescription: "",
		weaponImage: "",
		weaponName: "",
		weaponRarity: "",
		weaponSlot: "",
		weaponStats: [],
	};

	test("requires 10 gems (not charged)", async () => {
		const poor = await makeUser({ gems: 9 });
		await expect(createSubmission(poor, input)).rejects.toThrow("10 gems");
		const rich = await makeUser({ gems: 10 });
		const { id } = await createSubmission(rich, input);
		const doc = await WorkshopSubmissionModel.findById(id).lean();
		expect(doc?.itemFunction).toBe("ff0000");
		const profile = await ProfileModel.findOne({
			userId: new mongoose.Types.ObjectId(rich.id),
		}).lean();
		expect(profile?.gems).toBe(10);
	});

	test("rating is one per user and switchable; counters stay in sync", async () => {
		const owner = await makeUser({ gems: 10 });
		const { id } = await createSubmission(owner, input);
		const rater = await makeUser();
		await Promise.all([
			rateSubmission(rater, id, true),
			rateSubmission(rater, id, true),
		]);
		let summary = await rateSubmission(rater, id, false);
		expect(summary).toMatchObject({ no: 1, total: 1, yes: 0 });
		// A rating is a vote now (./submission-votes): not on your own submission.
		await expect(rateSubmission(owner, id, true)).rejects.toThrow(
			"own submission"
		);
		summary = await rateSubmission(await makeUser(), id, true);
		expect(summary).toMatchObject({ no: 1, total: 2, yes: 1 });
		const doc = await WorkshopSubmissionModel.findById(id).lean();
		expect(doc?.ratingYes).toBe(1);
		expect(doc?.ratingNo).toBe(1);
		expect(doc?.voteScore).toBe(0);
	});
});
