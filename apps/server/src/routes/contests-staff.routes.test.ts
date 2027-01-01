// /api/contests/admin over HTTP (#404), the staff side: who may do what, what
// can still change, removing an entry with a reason, and a confirmed winner
// whose art is really used.
import { describe, expect, test } from "bun:test";
import { CONTEST_ERROR_CODES as CODES } from "@hype/contracts/art-contests";
import { siteItemOfFunction } from "@hype/contracts/site-items";

import { getAlerts } from "../services/admin/alerts";
import {
	contests,
	datesOf,
	detail,
	enter,
	gallery,
	inputOf,
	moveTo,
	openContest,
	vote,
} from "../services/contests/testing";
import {
	db,
	expectError,
	makeUser,
	registerMediaUploadSuite,
	remove,
	type SessionUser,
} from "../services/media/testing/kit";

registerMediaUploadSuite();

const lastLog = async (): Promise<string> => {
	const row = await db.ServerLogModel.findOne()
		.sort({ _id: -1 })
		.lean<{ message: string }>();
	return row?.message ?? "";
};

const notices = (user: SessionUser, type: string) =>
	db.NotificationModel.find({ recipientId: user.id, type }).lean<
		{ message: string; payload: { href?: string } }[]
	>();

const removeEntry = (staff: SessionUser, entryId: string, reason: string) =>
	contests(staff, "POST", `/admin/entries/${entryId}/remove`, { reason });

const confirm = (staff: SessionUser, id: string, entryId: string) =>
	contests(staff, "POST", `/admin/${id}/confirm`, { entryId });

describe("setting up", () => {
	test("is for moderators, and is in the staff log", async () => {
		const player = await makeUser();
		const refused = await contests(player, "POST", "/admin", inputOf("banner"));
		expect(refused.status).toBe(403);
		await openContest();
		expect(await lastLog()).toContain('set up the art contest "Example');
	});

	test("a type without a place on the site is refused", async () => {
		const staff = await makeUser("mod");
		const body = { ...inputOf("banner"), type: "jigsaw" };
		const res = await contests(staff, "POST", "/admin", body);
		expect(res.status).toBe(400);
	});

	test("the type is fixed once somebody entered", async () => {
		const id = await openContest();
		const staff = await makeUser("mod");
		const change = (type: "avatarFrame" | "banner") =>
			contests(staff, "PUT", `/admin/${id}`, inputOf(type));
		expect((await change("avatarFrame")).status).toBe(200);
		expect((await change("banner")).status).toBe(200);
		await enter(await makeUser(), id);
		await expectError(await change("avatarFrame"), 409, CODES.hasEntries);
	});

	test("a form opened before someone else's change does not undo it", async () => {
		const id = await openContest();
		const staff = await makeUser("mod");
		const { version } = await detail(staff, id);
		const save = (title: string) =>
			contests(staff, "PUT", `/admin/${id}`, {
				...inputOf("banner"),
				title,
				version,
			});
		expect((await save("First")).status).toBe(200);
		await expectError(await save("Second"), 409, "CONFLICT");
		expect((await detail(staff, id)).title).toBe("First");
	});

	test("once voting started only its end can move", async () => {
		const id = await openContest();
		const staff = await makeUser("mod");
		const dates = datesOf("voting");
		await db.ArtContestModel.updateOne({ _id: id }, { $set: dates });
		const kept = {
			...inputOf("banner"),
			submissionsStartAt: dates.submissionsStartAt.toISOString(),
			votingStartsAt: dates.votingStartsAt.toISOString(),
		};
		const longer = await contests(staff, "PUT", `/admin/${id}`, kept);
		expect(longer.status).toBe(200);
		await expectError(
			await contests(staff, "PUT", `/admin/${id}`, inputOf("banner")),
			409,
			CODES.votingStarted
		);
		await moveTo(id, "finished");
		await expectError(
			await contests(staff, "PUT", `/admin/${id}`, kept),
			409,
			CODES.over
		);
	});

	test("only a contest nobody entered can be deleted", async () => {
		const [id, empty] = await Promise.all([openContest(), openContest()]);
		const staff = await makeUser("mod");
		await enter(await makeUser(), id);
		await expectError(
			await contests(staff, "DELETE", `/admin/${id}`),
			409,
			CODES.hasEntries
		);
		const res = await contests(staff, "DELETE", `/admin/${empty}`);
		expect(res.status).toBe(200);
		expect((await contests(null, "GET", `/${empty}`)).status).toBe(404);
	});
});

describe("removing an entry", () => {
	test("needs a reason, tells the player and is in the staff log", async () => {
		const id = await openContest();
		const [artist, voter, staff] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("mod"),
		]);
		const entry = await enter(artist, id);
		await moveTo(id, "voting");
		await vote(voter, id, entry.id);

		expect((await removeEntry(artist, entry.id, "Not mine")).status).toBe(403);
		expect((await removeEntry(staff, entry.id, "")).status).toBe(400);
		const res = await removeEntry(staff, entry.id, "Copied art");
		expect(res.status).toBe(200);

		expect(await lastLog()).toContain("Copied art");
		const [notice] = await notices(artist, "contest.entry_removed");
		expect(notice?.message).toContain("Copied art");
		expect(notice?.payload.href).toBe(`/contests/${id}`);
		expect((await gallery(null, id)).total).toBe(0);
		expect((await detail(artist, id)).myEntry?.removedReason).toBe(
			"Copied art"
		);
		// The vote went with it, so the voter can vote again.
		expect((await detail(voter, id)).myVote).toBeNull();
		await expectError(
			await vote(voter, id, entry.id),
			404,
			CODES.entryNotFound
		);
	});

	test("the player may send another picture, not the same one", async () => {
		const id = await openContest();
		const [artist, staff] = await Promise.all([makeUser(), makeUser("mod")]);
		const { id: entryId, uploadId } = await enter(artist, id);
		await removeEntry(staff, entryId, "Too small to see");
		await expectError(
			await contests(artist, "PUT", `/${id}/entry`, {
				title: "Again",
				uploadId,
			}),
			422,
			CODES.entryPicture
		);
		const again = await enter(artist, id);
		expect(again.removedReason).toBeNull();
		expect((await gallery(null, id)).total).toBe(1);
	});

	test("at the same moment as a vote or a new title leaves neither", async () => {
		const id = await openContest();
		const [artist, voter, staff] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("mod"),
		]);
		for (const phase of ["submissions", "voting", "voting"] as const) {
			// biome-ignore-start lint/performance/noAwaitInLoops: one round after another
			await moveTo(id, "submissions");
			const entry = await enter(artist, id);
			await moveTo(id, phase);
			const body = { title: "New title", uploadId: entry.uploadId };
			const [removed] = await Promise.all([
				removeEntry(staff, entry.id, "Copied art"),
				phase === "voting"
					? vote(voter, id, entry.id)
					: contests(artist, "PUT", `/${id}/entry`, body),
			]);
			expect(removed.status).toBe(200);
			expect((await gallery(null, id)).total).toBe(0);
			expect(
				await db.ArtContestVoteModel.countDocuments({ contestId: id })
			).toBe(0);
			// biome-ignore-end lint/performance/noAwaitInLoops: one round after another
		}
	});

	test("happens too when staff remove its picture", async () => {
		const id = await openContest();
		const [artist, staff] = await Promise.all([makeUser(), makeUser("mod")]);
		const { uploadId } = await enter(artist, id);
		expect((await remove(staff, uploadId)).status).toBe(200);
		expect((await gallery(null, id)).total).toBe(0);
		expect(await notices(artist, "contest.entry_removed")).toHaveLength(1);
	});
});

describe("confirming the winner", () => {
	test("is for admins, after voting, and only for the entry that leads", async () => {
		const id = await openContest();
		const [one, two, mod, admin] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("mod"),
			makeUser("admin"),
		]);
		const first = await enter(one, id);
		const second = await enter(two, id);
		await moveTo(id, "voting");
		await expectError(
			await confirm(admin, id, first.id),
			409,
			CODES.notFinished
		);
		await moveTo(id, "finished");
		expect((await confirm(mod, id, first.id)).status).toBe(403);
		await expectError(
			await confirm(admin, id, second.id),
			409,
			CODES.leaderChanged
		);
	});

	test("a banner becomes the home page card, once", async () => {
		const id = await openContest("banner");
		const [artist, admin] = await Promise.all([makeUser(), makeUser("admin")]);
		const entry = await enter(artist, id, { title: "Snow *night*" });
		await moveTo(id, "finished");
		expect((await confirm(admin, id, entry.id)).status).toBe(200);

		const { home } = await getAlerts();
		expect(home).toMatchObject({ active: true, background: entry.url });
		expect(home.messageHtml).toContain("Snow *night*");
		expect(home.messageHtml).toContain(`/contests/${id}`);
		expect((await detail(null, id)).winner?.confirmedAt).not.toBeNull();
		expect(await notices(artist, "contest.won")).toHaveLength(1);
		expect(await lastLog()).toContain("as the winner of the art contest");
		await expectError(await confirm(admin, id, entry.id), 409, CODES.confirmed);
	});

	test("an avatar frame becomes a shop item, and the winner has one", async () => {
		const id = await openContest("avatarFrame");
		const [artist, admin] = await Promise.all([makeUser(), makeUser("admin")]);
		const entry = await enter(artist, id, {
			title: "Ice ring",
			type: "avatarFrame",
		});
		await moveTo(id, "finished");
		expect((await confirm(admin, id, entry.id)).status).toBe(200);

		const { winner } = await detail(null, id);
		const item = await db.StoreItemModel.findById(winner?.itemId).lean<{
			function: string;
			name: string;
			price: number;
		}>();
		expect(item?.name).toBe("Ice ring");
		expect(item?.price).toBeGreaterThan(0);
		expect(siteItemOfFunction(item?.function)?.id).toContain(entry.uploadId);
		expect(
			await db.InventoryItemModel.countDocuments({
				itemId: winner?.itemId,
				userId: artist.id,
			})
		).toBe(1);
	});

	test("staff cannot confirm their own entry", async () => {
		const id = await openContest();
		const admin = await makeUser("admin");
		const entry = await enter(admin, id);
		await moveTo(id, "finished");
		await expectError(await confirm(admin, id, entry.id), 403, CODES.ownEntry);
	});

	test("a confirmed winner stays when a vote goes away later", async () => {
		const id = await openContest();
		const [one, two, voter, admin] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser("admin"),
		]);
		await enter(one, id);
		const second = await enter(two, id);
		await moveTo(id, "voting");
		await vote(voter, id, second.id);
		await moveTo(id, "finished");
		expect((await confirm(admin, id, second.id)).status).toBe(200);
		await db.ArtContestVoteModel.deleteMany({ entryId: second.id });
		expect((await detail(null, id)).winner?.entry.id).toBe(second.id);
	});

	test("a removed winner makes room for the next entry", async () => {
		const id = await openContest();
		const [one, two, admin] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("admin"),
		]);
		const first = await enter(one, id);
		const second = await enter(two, id);
		await moveTo(id, "finished");
		await confirm(admin, id, first.id);
		await removeEntry(admin, first.id, "Copied art");
		expect((await detail(null, id)).winner).toMatchObject({
			confirmedAt: null,
			entry: { id: second.id },
		});
		expect((await confirm(admin, id, second.id)).status).toBe(200);
	});
});
