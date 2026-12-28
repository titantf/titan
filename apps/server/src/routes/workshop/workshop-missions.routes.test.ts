// Missions in the Workshop over HTTP (titantf/titan#1531): the filters, the
// page, copies, and the ways in and out that a mission does not take.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type {
	WorkshopDetail,
	WorkshopFilters,
	WorkshopListItem,
	WorkshopMissionCopy,
} from "@hype/contracts/workshop";

import { clearTestDatabase } from "../../testing/db";
import { settleByVote } from "../../testing/staff-vote";
import {
	call,
	db,
	makeUser,
	oid,
	seedSubmission,
	type TestUser,
} from "../../testing/workshop-social";

const {
	GameServerModel,
	MissionPoolModel,
	mongoose,
	ProfileModel,
	ServerMissionModel,
	WorkshopSubmissionModel,
} = db;

setDefaultTimeout(60_000);

/** Only in the mission file, so an answer that has it leaks the file. */
const POP_MARK = "popfile-only-text-1531";
const POP = `WaveSchedule\n{\n\t// ${POP_MARK}\n}\n`;
const SLUG = "saved-mission-slug-1531";
const CHECK = "Wave 2 has no tank path";

const missionPart = (extra: Record<string, unknown> = {}) => ({
	allowCopy: true,
	checks: [{ level: "warning", message: CHECK }],
	credits: 1200,
	map: "mvm_decoy",
	missionId: new mongoose.Types.ObjectId(),
	missionName: "mvm_decoy_big_bots",
	name: "Big Bots",
	needsRafmod: false,
	popfile: POP,
	slug: SLUG,
	submittedAt: new Date(),
	tests: [],
	tier: "advanced",
	version: 1,
	waveCount: 2,
	waveList: [
		{ credits: 500, robots: 20, tanks: 0 },
		{ credits: 700, robots: 12, tanks: 1 },
	],
	...extra,
});

const seedMission = (
	owner: TestUser,
	part: Record<string, unknown> = {},
	extra: Record<string, unknown> = {}
) =>
	seedSubmission(owner, {
		author: true,
		mission: missionPart(part),
		missionTypes: ["Advanced"],
		title: "Big Bots",
		type: "Mission",
		...extra,
	});

const editBody = (extra: Record<string, unknown> = {}) => ({
	changelog: { description: "", title: "New pictures" },
	description: "Better text",
	screenshots: [{ url: "https://img.test/shot.png" }],
	tags: ["MvM"],
	thumbnail: "https://img.test/new.png",
	title: "Bigger Bots",
	type: "Mission",
	...extra,
});

const detailOf = async (id: string, user: TestUser | null) => {
	const reply = await call<WorkshopDetail>(
		"GET",
		`/submissions/${id}?view=0`,
		user
	);
	expect(reply.status).toBe(200);
	return reply.body;
};

let maker: TestUser;
let player: TestUser;
let mod: TestUser;

beforeAll(async () => {
	await clearTestDatabase();
	maker = await makeUser();
	player = await makeUser();
	mod = await makeUser("mod");
	await ProfileModel.updateMany({}, { $set: { gems: 100 } });
});

beforeEach(async () => {
	await Promise.all([
		GameServerModel.deleteMany({}),
		MissionPoolModel.deleteMany({}),
		ServerMissionModel.deleteMany({}),
		WorkshopSubmissionModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("the list", () => {
	const titles = async (query: string) => {
		const { body, status } = await call<{ items: WorkshopListItem[] }>(
			"GET",
			`/submissions?${query}`,
			null
		);
		expect(status).toBe(200);
		return body.items.map((item) => item.title).sort();
	};

	beforeEach(async () => {
		await seedMission(maker, { waveCount: 3 }, { title: "short" });
		await seedMission(
			maker,
			{ map: "mvm_mannworks", needsRafmod: true, tier: "expert", waveCount: 6 },
			{ title: "medium" }
		);
		await seedMission(maker, { waveCount: 7 }, { title: "long" });
		await seedSubmission(maker, { title: "old", type: "Mission" });
		await seedSubmission(maker, { title: "map", type: "Map" });
	});

	test("missions are a type with their own filters", async () => {
		expect(await titles("types=Mission")).toEqual([
			"long",
			"medium",
			"old",
			"short",
		]);
		expect(await titles("missionMaps=mvm_mannworks")).toEqual(["medium"]);
		expect(await titles("missionMaps=mvm_mannworks,mvm_decoy")).toHaveLength(3);
		expect(await titles("tiers=expert")).toEqual(["medium"]);
		expect(await titles("waves=short")).toEqual(["short"]);
		expect(await titles("waves=medium")).toEqual(["medium"]);
		expect(await titles("waves=short,long")).toEqual(["long", "short"]);
		expect(await titles("rafmod=yes")).toEqual(["medium"]);
		expect(await titles("rafmod=no")).toEqual(["long", "short"]);
		expect(await titles("tiers=advanced&waves=long&rafmod=no")).toEqual([
			"long",
		]);
	});

	test("an unknown value is refused", async () => {
		const answers = await Promise.all(
			["tiers=hard", "waves=12", "rafmod=maybe"].map((query) =>
				call("GET", `/submissions?${query}`, null)
			)
		);
		expect(answers.map(({ status }) => status)).toEqual([400, 400, 400]);
	});

	test("GET /filters has the difficulties and the maps with a mission", async () => {
		await seedMission(maker, { map: "mvm_gone" }, { deleted: true });
		const { body } = await call<WorkshopFilters>("GET", "/filters", null);
		expect(body.mission.map((row) => row.name)).toEqual([
			"Normal",
			"Intermediate",
			"Advanced",
			"Expert",
			"666",
			"Other",
		]);
		expect(body.missionMaps).toEqual(["mvm_decoy", "mvm_mannworks"]);
	});

	test("a card says map, waves and difficulty, never the file", async () => {
		const { body } = await call<{ items: WorkshopListItem[] }>(
			"GET",
			"/submissions?tiers=expert",
			mod
		);
		expect(body.items[0]?.subtitle).toBe("mvm_mannworks, 6 waves, Expert");
		const text = JSON.stringify(body);
		expect(text).not.toContain(POP_MARK);
		expect(text).not.toContain(SLUG);
	});
});

describe("the page", () => {
	test("everybody sees the mission; checks and slug stay inside", async () => {
		const id = await seedMission(maker);
		const seen = await Promise.all(
			[null, player].map((viewer) => detailOf(id, viewer))
		);
		for (const body of seen) {
			expect(body.mission).toEqual({
				allowCopy: true,
				approvedVersion: null,
				canReview: false,
				checks: [],
				credits: 1200,
				map: "mvm_decoy",
				needsRafmod: false,
				servers: [],
				slug: null,
				tier: "advanced",
				version: 1,
				waveList: [
					{ credits: 500, robots: 20, tanks: 0 },
					{ credits: 700, robots: 12, tanks: 1 },
				],
			});
			const text = JSON.stringify(body);
			expect(text).not.toContain(CHECK);
			expect(text).not.toContain(SLUG);
			expect(text).not.toContain(POP_MARK);
		}
	});

	test("its maker and staff see checks and slug, never the file", async () => {
		const id = await seedMission(maker);
		const seen = await Promise.all(
			[maker, mod].map((viewer) => detailOf(id, viewer))
		);
		for (const body of seen) {
			expect(body.mission?.checks).toEqual([
				{ level: "warning", message: CHECK },
			]);
			expect(body.mission?.slug).toBe(SLUG);
			expect(JSON.stringify(body)).not.toContain(POP_MARK);
		}
	});

	test("staff review a waiting mission, with no plain accept", async () => {
		const id = await seedMission(maker);
		const waiting = await detailOf(id, mod);
		expect(waiting.mission?.canReview).toBe(true);
		expect(waiting.permissions).toMatchObject({
			canClose: false,
			canReview: false,
		});
		expect((await detailOf(id, maker)).mission?.canReview).toBe(false);

		await WorkshopSubmissionModel.updateOne(
			{ _id: oid(id) },
			{ $set: { result: "changes" } }
		);
		const changes = await detailOf(id, mod);
		expect(changes.submission.result).toBe("changes");
		expect(changes.mission?.canReview).toBe(false);
	});

	test("lists the servers whose pool has it on, once accepted", async () => {
		const id = await seedMission(maker, {}, { result: "accepted" });
		const server = (address: string, alias: string, enabled = true) =>
			GameServerModel.create({ address, alias, enabled, region: "SEA" });
		const on = await server("203.0.113.7:27015", "Titan SG");
		const off = await server("203.0.113.8:27015", "Titan FR");
		const hidden = await server("203.0.113.9:27015", "Titan Test", false);
		await server("203.0.113.10:27015", "Titan US");
		await ServerMissionModel.create({
			bytes: POP.length,
			label: "Big Bots",
			map: "mvm_decoy",
			// The name it was accepted with, before a new version changed it.
			name: "mvm_decoy_first_name",
			popfile: POP,
			sha256: "a".repeat(64),
			source: "maker",
			submissionId: oid(id),
			tier: "advanced",
			waves: 2,
		});
		const entry = (state: boolean) => ({
			map: "mvm_decoy",
			mission: "mvm_decoy_first_name",
			on: state,
			weight: 1,
		});
		await MissionPoolModel.create([
			{
				entries: [entry(true)],
				name: "On",
				serverIds: [on._id, hidden._id],
			},
			{ entries: [entry(false)], name: "Off", serverIds: [off._id] },
		]);

		// Staff only tested it so far: no server is named.
		expect((await detailOf(id, null)).mission?.servers).toEqual([]);
		await WorkshopSubmissionModel.updateOne(
			{ _id: oid(id) },
			{ $set: { "mission.approvedVersion": 1 } }
		);
		const body = await detailOf(id, null);
		expect(body.mission?.servers).toEqual([
			{ id: String(on._id), name: "Titan SG" },
		]);
		expect(JSON.stringify(body)).not.toContain("203.0.113");
	});
});

describe("GET /:id/mission-copy", () => {
	test("gives the file when the maker allows copies", async () => {
		const id = await seedMission(maker);
		const { body, status } = await call<WorkshopMissionCopy>(
			"GET",
			`/submissions/${id}/mission-copy`,
			player
		);
		expect(status).toBe(200);
		expect(body).toEqual({ map: "mvm_decoy", name: "Big Bots", pop: POP });
	});

	test("is refused when the maker does not", async () => {
		const id = await seedMission(maker, { allowCopy: false });
		const reply = await call("GET", `/submissions/${id}/mission-copy`, player);
		expect(reply.status).toBe(403);
		expect(reply.code).toBe("COPY_NOT_ALLOWED");
		expect(JSON.stringify(reply.body)).not.toContain(POP_MARK);
	});

	test("needs an account, a mission, and a page that is not deleted", async () => {
		const id = await seedMission(maker);
		const path = (of: string) => `/submissions/${of}/mission-copy`;
		expect((await call("GET", path(id), null)).status).toBe(401);
		const old = await seedSubmission(maker, { type: "Mission" });
		expect((await call("GET", path(old), player)).status).toBe(404);
		const gone = await seedMission(maker, {}, { deleted: true });
		expect((await call("GET", path(gone), player)).status).toBe(404);
	});
});

describe("writes", () => {
	test("a mission is not made with the form", async () => {
		const { changelog: _changelog, ...body } = editBody();
		const reply = await call("POST", "/submissions", maker, body);
		expect(reply.status).toBe(422);
		expect(reply.code).toBe("PICK_A_MISSION");
		expect(await WorkshopSubmissionModel.countDocuments({})).toBe(0);
	});

	test("an edit changes the page and leaves the mission alone", async () => {
		const id = await seedMission(maker);
		const read = () =>
			WorkshopSubmissionModel.findById(id).select("+mission.popfile").lean();
		const before = await read();
		const reply = await call(
			"PATCH",
			`/submissions/${id}`,
			maker,
			editBody({
				file: "https://example.test/other.zip",
				mission: { map: "mvm_other", popfile: "x" },
				missionTypes: ["Normal"],
			})
		);
		expect(reply.status).toBe(200);
		const after = await read();
		expect(after).toMatchObject({
			author: true,
			description: "Better text",
			file: before?.file ?? "",
			missionTypes: ["Advanced"],
			tags: ["MvM"],
			thumbnail: "https://img.test/new.png",
			title: "Bigger Bots",
			type: "Mission",
		});
		expect(after?.mission).toEqual(before?.mission);
		const page = await detailOf(id, maker);
		expect(page.images.map((image) => image.url)).toEqual([
			"https://img.test/shot.png",
		]);
		expect(page.changelogs.at(-1)?.title).toBe("New pictures");
	});

	test("a mission stays one, and nothing else becomes one", async () => {
		const id = await seedMission(maker);
		await call("PATCH", `/submissions/${id}`, maker, editBody({ type: "Map" }));
		expect((await detailOf(id, maker)).submission.type).toBe("Mission");

		const map = await seedSubmission(maker, { type: "Map" });
		const reply = await call("PATCH", `/submissions/${map}`, maker, editBody());
		expect(reply.status).toBe(422);
		expect(reply.code).toBe("PICK_A_MISSION");
		expect((await detailOf(map, maker)).submission.type).toBe("Map");
	});

	test("staff can't accept one before an admin picked where it plays", async () => {
		const id = await seedMission(maker);
		await expect(settleByVote(id)).rejects.toMatchObject({
			code: "REVIEW_BLOCKED",
		});
		expect((await detailOf(id, mod)).submission.result).toBe("pending");
	});

	test("close and delete work as for every submission", async () => {
		const own = await seedMission(maker);
		expect(
			(await call("POST", `/submissions/${own}/close`, maker, { reason: "" }))
				.body
		).toMatchObject({ result: "closed" });
		const other = await seedMission(maker);
		// It waits for the staff vote, so no moderator closes it alone.
		const close = await call("POST", `/submissions/${other}/close`, mod, {
			reason: "No",
		});
		expect([close.status, close.code]).toEqual([409, "STAFF_VOTE_DECIDES"]);
		await settleByVote(other, "decline");
		const declined = await detailOf(other, maker);
		expect(declined.submission.result).toBe("closed_mod");
		expect(declined.permissions.canClose).toBe(false);
		// Nor does its maker close it over the staff's answer (#4183).
		const again = await call("POST", `/submissions/${other}/close`, maker, {
			reason: "Mine",
		});
		expect([again.status, again.code]).toEqual([409, "ALREADY_CLOSED"]);
		const kept = await detailOf(other, maker);
		expect(kept.submission.result).toBe("closed_mod");
		expect(kept.submission.remarks).toBe(declined.submission.remarks);
		const gone = await call("DELETE", `/submissions/${other}`, mod, {
			reason: "Spam",
		});
		expect(gone.status).toBe(200);
		expect((await call("GET", `/submissions/${other}`, player)).status).toBe(
			404
		);
	});
});

describe("a mission of the old site", () => {
	test("shows, can be edited and accepted as before", async () => {
		const id = await seedSubmission(maker, {
			file: "https://example.test/old.pop",
			missionTypes: ["Expert"],
			title: "Old mission",
			type: "Mission",
		});
		const page = await detailOf(id, null);
		expect(page.mission).toBeNull();
		expect(page.submission.missionTypes).toEqual(["Expert"]);

		const edit = await call("PATCH", `/submissions/${id}`, maker, editBody());
		expect(edit.status).toBe(200);
		const after = await detailOf(id, mod);
		expect(after.submission).toMatchObject({
			file: "https://example.test/old.pop",
			missionTypes: ["Expert"],
			title: "Bigger Bots",
		});
		await settleByVote(id);
		expect((await detailOf(id, mod)).submission.result).toBe("accepted");
	});
});
