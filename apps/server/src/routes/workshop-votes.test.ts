// HTTP tests of workshop up and down votes (PUT /submissions/:id/vote): set,
// switch, clear, the own-submission rule, counters under concurrent votes,
// `myVote` in lists, old Yes / Nope ratings read as votes, the sorts and the
// recount job. A vote pays nothing.
import { afterAll, describe, expect, test } from "bun:test";
import type {
	RatingSummary,
	WorkshopDetail,
	WorkshopList,
} from "@hype/contracts/workshop";
import type { SetVoteResult } from "@hype/contracts/workshop-social";

import { recountWorkshopSocial } from "../services/workshop/social-recount";
import {
	voteSortKeys,
	wilsonLowerBound,
} from "../services/workshop/social-rules";
import { clearTestDatabase } from "../testing/db";
import type { TestUser } from "../testing/workshop-social";
import {
	call,
	db,
	makeUser,
	makeUsers,
	oid,
	seedSubmission,
} from "../testing/workshop-social";

const {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	WorkshopRatingModel,
	WorkshopSubmissionModel,
} = db;

const vote = (user: TestUser | null, id: string, value: unknown) =>
	call<SetVoteResult>("PUT", `/submissions/${id}/vote`, user, { value });

const stored = (id: string) => WorkshopSubmissionModel.findById(id).lean();
const votesOn = (...ids: string[]) =>
	WorkshopRatingModel.countDocuments({ workshopId: { $in: ids } });

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("pure rules", () => {
	test("the Wilson lower bound ranks 90 of 100 above 3 of 3", () => {
		expect(wilsonLowerBound(0, 0)).toBe(0);
		expect(wilsonLowerBound(3, 0)).toBeCloseTo(0.4385, 3);
		expect(wilsonLowerBound(90, 10)).toBeCloseTo(0.8256, 3);
		expect(wilsonLowerBound(90, 10)).toBeGreaterThan(wilsonLowerBound(3, 0));
		expect(wilsonLowerBound(0, 5)).toBe(0);
		expect(voteSortKeys(5, 7).voteScore).toBe(-2);
	});
});

describe("PUT /submissions/:id/vote", () => {
	test("set, switch and clear keep the counters and sort keys right", async () => {
		const owner = await makeUser();
		const voter = await makeUser();
		const id = await seedSubmission(owner);

		const up = await vote(voter, id, 1);
		expect(up.status).toBe(200);
		expect(up.body).toEqual({ downvotes: 0, myVote: 1, score: 1, upvotes: 1 });
		expect(await stored(id)).toMatchObject({
			ratingNo: 0,
			ratingYes: 1,
			...voteSortKeys(1, 0),
		});

		// The same vote again changes nothing.
		expect((await vote(voter, id, 1)).body.upvotes).toBe(1);

		const down = await vote(voter, id, -1);
		expect(down.body).toEqual({
			downvotes: 1,
			myVote: -1,
			score: -1,
			upvotes: 0,
		});
		expect(await stored(id)).toMatchObject({
			ratingNo: 1,
			ratingYes: 0,
			voteBest: 0,
			voteScore: -1,
		});

		const cleared = await vote(voter, id, 0);
		expect(cleared.body).toEqual({
			downvotes: 0,
			myVote: 0,
			score: 0,
			upvotes: 0,
		});
		expect(await votesOn(id)).toBe(0);
		expect(await stored(id)).toMatchObject({ ratingNo: 0, ratingYes: 0 });
	});

	test("refuses your own submission, signed-out callers and bad input", async () => {
		const owner = await makeUser();
		const voter = await makeUser();
		const id = await seedSubmission(owner);

		const own = await vote(owner, id, 1);
		expect(own.status).toBe(403);
		expect(own.code).toBe("OWN_SUBMISSION");
		expect((await vote(owner, id, -1)).code).toBe("OWN_SUBMISSION");
		expect(await stored(id)).toMatchObject({ ratingNo: 0, ratingYes: 0 });

		expect((await vote(null, id, 1)).status).toBe(401);
		expect((await vote(voter, id, 2)).status).toBe(400);
		expect((await vote(voter, id, "1")).status).toBe(400);
		expect((await vote(voter, "nope", 1)).status).toBe(400);

		const deleted = await seedSubmission(owner, { deleted: true });
		expect((await vote(voter, deleted, 1)).status).toBe(404);
		expect(await votesOn(id, deleted)).toBe(0);
	});

	test("concurrent votes by many players are all counted", async () => {
		const owner = await makeUser();
		const voters = await makeUsers(12);
		const id = await seedSubmission(owner);

		const replies = await Promise.all(
			voters.map((voter, i) => vote(voter, id, i < 8 ? 1 : -1))
		);
		expect(replies.map((r) => r.status)).toEqual(voters.map(() => 200));
		expect(await stored(id)).toMatchObject({
			ratingNo: 4,
			ratingYes: 8,
			...voteSortKeys(8, 4),
		});
		expect(await votesOn(id)).toBe(12);

		// Six upvoters take theirs back at the same moment.
		await Promise.all(voters.slice(0, 6).map((voter) => vote(voter, id, 0)));
		expect(await stored(id)).toMatchObject({
			ratingNo: 4,
			ratingYes: 2,
			...voteSortKeys(2, 4),
		});
		expect(await votesOn(id)).toBe(6);
	});

	test("one player's double click counts once", async () => {
		const owner = await makeUser();
		const voter = await makeUser();
		const id = await seedSubmission(owner);
		const replies = await Promise.all(
			Array.from({ length: 5 }, () => vote(voter, id, 1))
		);
		expect(replies.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
		expect(await stored(id)).toMatchObject({ ratingNo: 0, ratingYes: 1 });
		expect(await votesOn(id)).toBe(1);
	});

	test("a vote moves no credits, gems or ledger rows", async () => {
		const owner = await makeUser();
		const voter = await makeUser();
		const id = await seedSubmission(owner);
		await vote(voter, id, 1);
		await vote(voter, id, -1);
		const userId = { $in: [owner.id, voter.id] };
		const profiles = await ProfileModel.find({ userId }).lean();
		expect(profiles).toHaveLength(2);
		for (const profile of profiles) {
			expect(profile.credits ?? 0).toBe(0);
			expect(profile.gems ?? 0).toBe(0);
		}
		expect(await LedgerEntryModel.countDocuments({ userId })).toBe(0);
	});
});

describe("votes in lists and on the detail page", () => {
	test("cards and the detail carry myVote, upvotes, downvotes and score", async () => {
		const owner = await makeUser();
		const fan = await makeUser();
		const critic = await makeUser();
		const id = await seedSubmission(owner);
		await vote(fan, id, 1);
		await vote(critic, id, -1);
		await vote(await makeUser(), id, 1);

		const cardFor = async (user: TestUser | null) => {
			const list = await call<WorkshopList>(
				"GET",
				"/submissions?sort=new",
				user
			);
			expect(list.status).toBe(200);
			return list.body.items.find((item) => item.id === id);
		};
		expect(await cardFor(fan)).toMatchObject({
			downvotes: 1,
			myVote: 1,
			score: 1,
			upvotes: 2,
		});
		expect((await cardFor(critic))?.myVote).toBe(-1);
		expect((await cardFor(owner))?.myVote).toBe(0);
		expect((await cardFor(null))?.myVote).toBe(0);

		const detail = await call<WorkshopDetail>(
			"GET",
			`/submissions/${id}?view=0`,
			critic
		);
		expect(detail.body).toMatchObject({
			downvotes: 1,
			myVote: -1,
			score: 1,
			upvotes: 2,
		});
	});

	test("old Yes / Nope ratings are votes, and the old route still works", async () => {
		const owner = await makeUser();
		const yes = await makeUser();
		const no = await makeUser();
		// A submission and ratings as the old code wrote them: no sort keys.
		const id = await seedSubmission(owner);
		await WorkshopSubmissionModel.collection.updateOne(
			{ _id: oid(id) },
			{
				$set: { ratingNo: 1, ratingYes: 1 },
				$unset: { favouriteCount: "", voteBest: "", voteScore: "" },
			}
		);
		await WorkshopRatingModel.create([
			{ response: true, userId: yes.id, workshopId: id },
			{ response: false, userId: no.id, workshopId: id },
		]);

		const asYes = await call<WorkshopDetail>(
			"GET",
			`/submissions/${id}?view=0`,
			yes
		);
		expect(asYes.body).toMatchObject({
			downvotes: 1,
			favouriteCount: 0,
			myVote: 1,
			score: 0,
			upvotes: 1,
		});
		expect(asYes.body.myRating?.response).toBe(true);

		// The old Yes player downvotes through the deprecated route.
		const rated = await call<RatingSummary>(
			"POST",
			`/submissions/${id}/rating`,
			yes,
			{ response: "no" }
		);
		expect(rated.status).toBe(200);
		expect(rated.body).toMatchObject({ no: 2, total: 2, yes: 0 });
		// The old Nope player clears theirs with the new one.
		expect((await vote(no, id, 0)).body).toEqual({
			downvotes: 1,
			myVote: 0,
			score: -1,
			upvotes: 0,
		});
		expect(await stored(id)).toMatchObject({ voteBest: 0, voteScore: -1 });
	});

	test("top sorts by net score, best by the Wilson bound", async () => {
		const owner = await makeUser();
		const word = `sortcheck${Date.now()}`;
		const seed = (title: string, up: number, down: number) =>
			seedSubmission(owner, {
				ratingNo: down,
				ratingYes: up,
				tags: [word],
				title,
				...voteSortKeys(up, down),
			});
		// net 3, bound 0.44 | net 80, 0.83 | net 100, 0.56 | net 5, 0.43
		const few = await seed("three of three", 3, 0);
		const proven = await seed("ninety of a hundred", 90, 10);
		const big = await seed("three hundred of five hundred", 300, 200);
		const split = await seed("sixty of a hundred and fifteen", 60, 55);
		const order = async (sort: string) => {
			const list = await call<WorkshopList>(
				"GET",
				`/submissions?sort=${sort}&search=${word}`,
				null
			);
			expect(list.status).toBe(200);
			return list.body.items.map((item) => item.id);
		};
		expect(await order("top")).toEqual([big, proven, split, few]);
		expect(await order("best")).toEqual([proven, big, few, split]);
		expect(await order("worst")).toEqual([few, split, proven, big]);
	});
});

describe("workshop-recount", () => {
	test("rebuilds counters and sort keys from the vote rows", async () => {
		const owner = await makeUser();
		const voters = await makeUsers(3);
		const id = await seedSubmission(owner);
		await Promise.all(voters.map((voter) => vote(voter, id, 1)));
		await WorkshopSubmissionModel.collection.updateOne(
			{ _id: oid(id) },
			{
				$set: { favouriteCount: 9, ratingNo: 7, ratingYes: 0 },
				$unset: { voteBest: "", voteScore: "" },
			}
		);
		const first = await recountWorkshopSocial();
		expect(first.submissionsFixed).toBeGreaterThanOrEqual(1);
		expect(await stored(id)).toMatchObject({
			favouriteCount: 0,
			ratingNo: 0,
			ratingYes: 3,
			...voteSortKeys(3, 0),
		});
		const second = await recountWorkshopSocial();
		expect(second.submissionsFixed).toBe(0);
		expect(second.collectionsFixed).toBe(0);
	});
});
