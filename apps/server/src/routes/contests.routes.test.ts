// /api/contests over HTTP (#404), the players' side: the windows, one entry
// and one vote per player, pictures, and hidden vote counts.
import { describe, expect, test } from "bun:test";
import { CONTEST_ERROR_CODES as CODES } from "@hype/contracts/art-contests";
import { contestsPageSchema } from "@hype/contracts/art-contests-schemas";
import { MEDIA_UPLOAD_ERROR_CODES } from "@hype/contracts/media-uploads";

import {
	contests,
	detail,
	enter,
	gallery,
	moveTo,
	openContest,
	pictureFor,
	vote,
} from "../services/contests/testing";
import {
	ban,
	db,
	expectError,
	makeUser,
	registerMediaUploadSuite,
	remove,
	uploaded,
} from "../services/media/testing/kit";
import {
	animatedWebp,
	png,
} from "../services/page-background/testing/pictures";

registerMediaUploadSuite();

describe("entries", () => {
	test("are taken only while submissions are open", async () => {
		const id = await openContest();
		const player = await makeUser();
		const body = { title: "Snow", uploadId: await pictureFor(player) };
		for (const phase of ["upcoming", "voting", "finished"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one contest moves through its phases.
			await moveTo(id, phase);
			await expectError(
				await contests(player, "PUT", `/${id}/entry`, body),
				409,
				CODES.submissionsClosed
			);
		}
		await moveTo(id, "submissions");
		const res = await contests(player, "PUT", `/${id}/entry`, body);
		expect(res.status).toBe(200);
	});

	test("one per player: another one replaces it", async () => {
		const id = await openContest();
		const player = await makeUser();
		const first = await enter(player, id, { title: "First" });
		const second = await enter(player, id, { title: "Second" });
		expect(second.id).toBe(first.id);
		const { items, total } = await gallery(player, id);
		expect(total).toBe(1);
		expect(items[0]).toMatchObject({ mine: true, title: "Second" });
	});

	test("a new title keeps the entry's place, a new picture does not", async () => {
		const id = await openContest();
		const player = await makeUser();
		const { uploadId } = await enter(player, id);
		const sentAt = async () => (await gallery(null, id)).items[0]?.submittedAt;
		const before = await sentAt();
		await contests(player, "PUT", `/${id}/entry`, { title: "New", uploadId });
		expect(await sentAt()).toBe(before);
		await enter(player, id);
		expect(await sentAt()).not.toBe(before);
	});

	test("can be taken back until submissions close", async () => {
		const id = await openContest();
		const player = await makeUser();
		await enter(player, id);
		await moveTo(id, "voting");
		await expectError(
			await contests(player, "DELETE", `/${id}/entry`),
			409,
			CODES.submissionsClosed
		);
		await moveTo(id, "submissions");
		const res = await contests(player, "DELETE", `/${id}/entry`);
		expect(res.status).toBe(200);
		expect((await gallery(null, id)).total).toBe(0);
		await expectError(
			await contests(player, "DELETE", `/${id}/entry`),
			404,
			CODES.entryNotFound
		);
	});

	test("the picture is the player's own, still, and fits the type", async () => {
		const id = await openContest();
		const [player, other] = await Promise.all([makeUser(), makeUser()]);
		const uploads = await Promise.all([
			pictureFor(other),
			uploaded(player, animatedWebp()).then((picture) => picture.id),
			uploaded(player, png(400, 200)).then((picture) => picture.id),
			uploaded(player, png(1300, 1300)).then((picture) => picture.id),
		]);
		const answers = await Promise.all(
			uploads.map((uploadId) =>
				contests(player, "PUT", `/${id}/entry`, { title: "Snow", uploadId })
			)
		);
		await Promise.all(
			answers.map((res) => expectError(res, 422, CODES.entryPicture))
		);
		expect((await gallery(null, id)).total).toBe(0);
	});

	test("need a signed-in player who is not banned", async () => {
		const id = await openContest();
		const player = await makeUser();
		const body = { title: "Snow", uploadId: await pictureFor(player) };
		const anyone = await contests(null, "PUT", `/${id}/entry`, body);
		expect(anyone.status).toBe(401);
		await ban(player);
		const banned = await contests(player, "PUT", `/${id}/entry`, body);
		expect(banned.status).toBe(403);
	});

	test("keep their picture: it cannot be removed under them", async () => {
		const id = await openContest();
		const player = await makeUser();
		const { uploadId } = await enter(player, id);
		await expectError(
			await remove(player, uploadId),
			409,
			MEDIA_UPLOAD_ERROR_CODES.inContest
		);
		await contests(player, "DELETE", `/${id}/entry`);
		expect((await remove(player, uploadId)).status).toBe(200);
	});

	test("keep the picture of a staff member who plays, too", async () => {
		const id = await openContest();
		const staff = await makeUser("mod");
		const { uploadId } = await enter(staff, id);
		await expectError(
			await remove(staff, uploadId),
			409,
			MEDIA_UPLOAD_ERROR_CODES.inContest
		);
		expect((await gallery(null, id)).total).toBe(1);
	});
});

describe("votes", () => {
	test("are taken only while voting is open", async () => {
		const id = await openContest();
		const [artist, voter] = await Promise.all([makeUser(), makeUser()]);
		const entry = await enter(artist, id);
		for (const phase of ["upcoming", "submissions", "finished"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one contest moves through its phases.
			await moveTo(id, phase);
			await expectError(
				await vote(voter, id, entry.id),
				409,
				CODES.votingClosed
			);
			await expectError(
				await contests(voter, "DELETE", `/${id}/vote`),
				409,
				CODES.votingClosed
			);
		}
		await moveTo(id, "voting");
		expect((await vote(voter, id, entry.id)).status).toBe(200);
	});

	test("one per player: it moves, and can be taken back", async () => {
		const id = await openContest();
		const [one, two, voter] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const [first, second] = await Promise.all([enter(one, id), enter(two, id)]);
		await moveTo(id, "voting");
		await vote(voter, id, first.id);
		await vote(voter, id, second.id);
		expect(await db.ArtContestVoteModel.countDocuments({ contestId: id })).toBe(
			1
		);
		expect((await detail(voter, id)).myVote).toBe(second.id);
		await contests(voter, "DELETE", `/${id}/vote`);
		expect((await detail(voter, id)).myVote).toBeNull();
	});

	test("two at the same moment still count once", async () => {
		await db.ArtContestVoteModel.deleteMany({});
		const id = await openContest();
		const [artist, voter] = await Promise.all([makeUser(), makeUser()]);
		const entry = await enter(artist, id);
		await moveTo(id, "voting");
		const answers = await Promise.all([
			vote(voter, id, entry.id),
			vote(voter, id, entry.id),
		]);
		expect(answers.map((res) => res.status)).toEqual([200, 200]);
		expect(await db.ArtContestVoteModel.countDocuments()).toBe(1);
	});

	test("never on the own entry, nor on one of another contest", async () => {
		const [id, elsewhere] = await Promise.all([openContest(), openContest()]);
		const [artist, other] = await Promise.all([makeUser(), makeUser()]);
		const [own, foreign] = await Promise.all([
			enter(artist, id),
			enter(other, elsewhere),
		]);
		await moveTo(id, "voting");
		await expectError(await vote(artist, id, own.id), 403, CODES.ownEntry);
		await expectError(
			await vote(artist, id, foreign.id),
			404,
			CODES.entryNotFound
		);
	});

	test("need a signed-in player who is not banned", async () => {
		const id = await openContest();
		const [artist, voter] = await Promise.all([makeUser(), makeUser()]);
		const entry = await enter(artist, id);
		await moveTo(id, "voting");
		const body = { entryId: entry.id };
		const anyone = await contests(null, "PUT", `/${id}/vote`, body);
		expect(anyone.status).toBe(401);
		await ban(voter);
		expect((await vote(voter, id, entry.id)).status).toBe(403);
	});

	test("counts are hidden from everyone until voting ends", async () => {
		const id = await openContest();
		const [artist, voter, staff] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("admin"),
		]);
		const entry = await enter(artist, id);
		await moveTo(id, "voting");
		await vote(voter, id, entry.id);
		const during = await gallery(staff, id);
		expect(during.items.map((item) => item.votes)).toEqual([null]);
		expect((await detail(staff, id)).winner).toBeNull();
		await moveTo(id, "finished");
		const after = await gallery(null, id);
		expect(after.items.map((item) => item.votes)).toEqual([1]);
	});
});

describe("results", () => {
	test("most votes win, and a tie goes to the earlier entry", async () => {
		const id = await openContest();
		const [one, two, three] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const early = await enter(one, id, { title: "Early" });
		const late = await enter(two, id, { title: "Late" });
		await moveTo(id, "voting");
		await vote(two, id, early.id);
		await vote(one, id, late.id);
		await moveTo(id, "finished");
		expect((await detail(null, id)).winner).toMatchObject({
			confirmedAt: null,
			entry: { title: "Early", votes: 1 },
		});
		await moveTo(id, "voting");
		await vote(three, id, late.id);
		await moveTo(id, "finished");
		expect((await detail(null, id)).winner?.entry.title).toBe("Late");
		const { items } = await gallery(null, id);
		expect(items.map((item) => item.title)).toEqual(["Late", "Early"]);
	});

	test("a contest nobody entered has no winner", async () => {
		const id = await openContest();
		await moveTo(id, "finished");
		expect((await detail(null, id)).winner).toBeNull();
	});
});

test("the list shows every contest with its phase, the last to end first", async () => {
	await db.ArtContestModel.deleteMany({});
	const past = await openContest();
	const running = await openContest();
	await moveTo(past, "finished");
	const res = await contests(null, "GET");
	const { items } = contestsPageSchema.parse(await res.json());
	expect(items.map(({ id, phase }) => [id, phase])).toEqual([
		[running, "submissions"],
		[past, "finished"],
	]);
});
