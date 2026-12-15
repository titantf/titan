// Challenge packs on the contracts hub over HTTP: the Smissmas season pack is
// made once and only in season, a player starts, drops (free, progress kept),
// resumes and finishes a pack from the website. Abuse cases: a second start,
// an unknown, ended or code-only pack, a visitor.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { HubPackResultSchema } from "@hype/contracts/contracts-hub";
import {
	ChallengeModel,
	ChallengeSetModel,
	LawModuleModel,
	mongoose,
	UserChallengeModel,
} from "@hype/db";

import { player } from "../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { hubHarness } from "../../testing/hub-harness";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { card, codeOf, hubOf, send } = await hubHarness();
const { ensureSeasonPack, SMISSMAS_2026 } = await import(
	"../../services/challenges/season-pack"
);

setDefaultTimeout(60_000);

const DAY = 86_400_000;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("challenge packs", () => {
	/** The Smissmas pack, its season moved around today. */
	const pack = (from: number, until: number) => ({
		...SMISSMAS_2026,
		expiresAt: new Date(Date.now() + until),
		unlockAt: new Date(Date.now() + from),
	});
	const seedLaw = () =>
		LawModuleModel.insertMany(
			["kill", "heal", "play_time", "win_round", "assist"].map((code) => ({
				code,
				description: `Counts ${code}`,
			}))
		);

	test("the season pack is made once, only in season, only with its modules", async () => {
		expect(await ensureSeasonPack(pack(-DAY, 30 * DAY))).toMatchObject({
			missing: ["kill", "heal", "play_time", "win_round", "assist"],
			reason: "missing-modules",
		});
		await seedLaw();
		expect(await ensureSeasonPack(pack(-DAY, -1000))).toMatchObject({
			created: false,
			reason: "ended",
		});
		const made = await ensureSeasonPack(pack(-DAY, 30 * DAY));
		expect(made.created).toBe(true);
		expect(await ensureSeasonPack(pack(-DAY, 30 * DAY))).toMatchObject({
			created: false,
			reason: "exists",
		});
		const set = await ChallengeSetModel.findOne({
			seasonKey: "smissmas-2026",
		}).lean();
		expect(set).toMatchObject({
			code: "",
			enabled: true,
			name: "Smissmas 2026",
			plusMonths: 12,
			rewardRequirement: 0,
		});
		expect(await ChallengeModel.countDocuments({ setId: set?._id })).toBe(5);
	});

	test("a pack is a card: start, drop (progress kept), resume, finish", async () => {
		await seedLaw();
		const made = await ensureSeasonPack(pack(-DAY, 30 * DAY));
		const id = made.created ? made.setId : "";
		const me = await player();

		// Visitors see the job board only.
		const visitor = await hubOf(await send("GET", "/hub", null));
		expect(visitor.contracts.some((c) => c.kind === "challenge")).toBe(false);

		let hub = await hubOf(await send("GET", "/hub", me.userId));
		let pack1 = card(hub.contracts, id);
		expect(pack1).toMatchObject({
			deadline: null,
			dropFeeCents: null,
			kind: "challenge",
			name: "Smissmas 2026",
			status: "offered",
		});
		expect(pack1?.offerEndsAt).not.toBeNull();
		expect(pack1?.tasks).toHaveLength(5);
		expect(pack1?.tasks.map((t) => t.rule.module).sort()).toEqual([
			"assist",
			"heal",
			"kill",
			"play_time",
			"win_round",
		]);
		expect(pack1?.rewards).toContainEqual({ amount: 12, kind: "plus" });

		let res = await send("POST", `/hub/challenges/${id}/start`, me.userId);
		expect(res.status).toBe(200);
		let out = HubPackResultSchema.parse(await res.json());
		expect(out.status).toBe("accepted");
		pack1 = card(out.hub.contracts, id);
		expect(pack1?.status).toBe("active");
		expect(pack1?.dropFeeCents).toBe(0);
		expect(pack1?.deadline).not.toBeNull();
		expect(
			await UserChallengeModel.countDocuments({ setId: id, userId: me.userId })
		).toBe(5);

		res = await send("POST", `/hub/challenges/${id}/start`, me.userId);
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("ALREADY_ACCEPTED");

		// Some progress, then a drop: the progress stays.
		await UserChallengeModel.updateMany(
			{ setId: id, userId: me.userId },
			{ $set: { progress: 3 } }
		);
		res = await send("POST", `/hub/challenges/${id}/drop`, me.userId);
		expect(res.status).toBe(200);
		out = HubPackResultSchema.parse(await res.json());
		expect(out.status).toBe("disabled");
		expect(card(out.hub.contracts, id)?.status).toBe("offered");
		res = await send("POST", `/hub/challenges/${id}/start`, me.userId);
		out = HubPackResultSchema.parse(await res.json());
		expect(out.status).toBe("reenabled");
		expect(card(out.hub.contracts, id)?.tasks.map((t) => t.progress)).toEqual([
			3, 3, 3, 3, 3,
		]);

		// Finished in game: paid out, with the time it finished.
		const at = new Date(Date.now() - 60_000);
		await UserChallengeModel.updateMany(
			{ setId: id, userId: me.userId },
			{ $set: { completedAt: at, status: "completed" } }
		);
		hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(hub.contracts, id)).toMatchObject({
			claimedAt: at.toISOString(),
			status: "rewarded",
		});
		res = await send("POST", `/hub/challenges/${id}/drop`, me.userId);
		expect(await codeOf(res)).toBe("ALREADY_COMPLETED");
	});

	test("unknown, ended and code-only packs cannot be started", async () => {
		await seedLaw();
		const made = await ensureSeasonPack(pack(-DAY, 30 * DAY));
		const id = made.created ? made.setId : "";
		const me = await player();
		let res = await send(
			"POST",
			`/hub/challenges/${new mongoose.Types.ObjectId()}/start`,
			me.userId
		);
		expect(res.status).toBe(404);
		expect(await codeOf(res)).toBe("SET_UNAVAILABLE");
		res = await send("POST", `/hub/challenges/${id}/drop`, me.userId);
		expect(await codeOf(res)).toBe("NOT_ACCEPTED");
		expect(
			(await send("POST", `/hub/challenges/${id}/start`, null)).status
		).toBe(401);

		await ChallengeSetModel.updateOne({ _id: id }, { $set: { code: "ELF" } });
		let hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(hub.contracts, id)).toBeUndefined();
		res = await send("POST", `/hub/challenges/${id}/start`, me.userId);
		expect(await codeOf(res)).toBe("SET_UNAVAILABLE");

		await ChallengeSetModel.updateOne(
			{ _id: id },
			{ $set: { code: "", expiresAt: new Date(Date.now() - 1000) } }
		);
		hub = await hubOf(await send("GET", "/hub", me.userId));
		expect(card(hub.contracts, id)).toBeUndefined();
		res = await send("POST", `/hub/challenges/${id}/start`, me.userId);
		expect(await codeOf(res)).toBe("SET_UNAVAILABLE");
	});
});
