// HTTP tests of the staff log rows for someone else's community vote or
// Workshop submission: a staff change writes exactly one, the owner's own
// change (staff or not) writes none.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { clearTestDatabase } from "../testing/db";
import {
	call,
	db,
	makeUser,
	oid,
	seedSubmission,
	type TestUser,
} from "../testing/workshop-social";

const { mongoose, ServerLogModel, VoteModel, VoteOptionModel } = db;

let player: TestUser;
let mod: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	player = await makeUser();
	mod = await makeUser("mod");
}, 60_000);

beforeEach(async () => {
	await ServerLogModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

async function seedVote(owner: TestUser): Promise<string> {
	const vote = await VoteModel.create({
		steamId: owner.steamId,
		title: "More maps?",
		userId: oid(owner.id),
	});
	await VoteOptionModel.insertMany(
		["Yes", "No"].map((text, position) => ({
			position,
			text,
			voteId: vote._id,
		}))
	);
	return String(vote._id);
}

/** What the only row of the log says; it is the moderator's and has no undo. */
async function onlyRow(): Promise<string> {
	const rows = await ServerLogModel.find({}).lean();
	expect(rows).toHaveLength(1);
	expect(String(rows[0]?.actorId)).toBe(mod.id);
	expect(rows[0]?.undo).toBeUndefined();
	return rows[0]?.message ?? "";
}

const noRow = async () =>
	expect(await ServerLogModel.countDocuments({})).toBe(0);

const send = async (
	method: string,
	path: string,
	user: TestUser,
	body: unknown
) => expect((await call(method, path, user, body)).status).toBe(200);

describe("community votes", () => {
	const edited = { options: ["Yes", "Never"], title: "Fewer maps?" };

	test("edit", async () => {
		const id = await seedVote(player);
		await send("PATCH", `/votes/${id}`, player, edited);
		await send("PATCH", `/votes/${await seedVote(mod)}`, mod, edited);
		await noRow();

		const other = await seedVote(player);
		await send("PATCH", `/votes/${other}`, mod, edited);
		const row = await onlyRow();
		expect(row).toContain(
			`edited vote ${other} "More maps?" of ${player.steamId} (`
		);
		expect(row).toContain("title: More maps? -> Fewer maps?");
		expect(row).toContain("options: Yes, No -> Yes, Never");
		expect(row).not.toContain("banner");
	});

	test("close: the same close sent twice is one row", async () => {
		const reason = { reason: "Duplicate" };
		await send(
			"POST",
			`/votes/${await seedVote(player)}/close`,
			player,
			reason
		);
		await send("POST", `/votes/${await seedVote(mod)}/close`, mod, reason);
		await noRow();

		const id = await seedVote(player);
		await send("POST", `/votes/${id}/close`, mod, reason);
		await send("POST", `/votes/${id}/close`, mod, reason);
		expect(await onlyRow()).toContain(
			`closed vote ${id} "More maps?" of ${player.steamId} (pending -> closed_mod; reason: Duplicate)`
		);
	});

	test("delete", async () => {
		const reason = { reason: "Spam" };
		await send("DELETE", `/votes/${await seedVote(player)}`, player, reason);
		await send("DELETE", `/votes/${await seedVote(mod)}`, mod, reason);
		await noRow();

		const id = await seedVote(player);
		await send("DELETE", `/votes/${id}`, mod, reason);
		expect(await onlyRow()).toContain(
			`deleted vote ${id} "More maps?" of ${player.steamId} (reason: Spam)`
		);
	});
});

describe("Workshop submissions", () => {
	test("edit", async () => {
		const edited = {
			changelog: { title: "New name" },
			title: "Renamed",
			type: "Other",
		};
		const path = (item: string) => `/submissions/${item}`;
		await send("PATCH", path(await seedSubmission(player)), player, edited);
		await send("PATCH", path(await seedSubmission(mod)), mod, edited);
		await noRow();

		const id = await seedSubmission(player);
		await send("PATCH", path(id), mod, edited);
		const row = await onlyRow();
		expect(row).toContain(
			`edited workshop submission ${id} "Seeded submission" of user ${player.id} (`
		);
		expect(row).toContain("title: Seeded submission -> Renamed");
	});

	test("take-down", async () => {
		const reason = { reason: "Stolen work" };
		const path = (item: string) => `/submissions/${item}/close`;
		await send("POST", path(await seedSubmission(player)), player, reason);
		await send("POST", path(await seedSubmission(mod)), mod, reason);
		await noRow();

		const id = await seedSubmission(player, { result: "accepted" });
		await send("POST", path(id), mod, reason);
		expect(await onlyRow()).toContain(
			`took down workshop submission ${id} "Seeded submission" of user ${player.id} (accepted -> closed_mod; reason: Stolen work)`
		);
	});
});
