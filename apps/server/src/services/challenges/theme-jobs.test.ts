// Ended themes feed the job pool (#1411): a pack that passes its end date
// becomes jobs with no staff step, a second run writes nothing, holiday goals
// wait for their holiday, and coded, player-made and running packs stay out.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	ContractModel,
	ContractOfferModel,
	ContractTaskModel,
	GameContractRewardModel,
	LawModuleModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";

import { convertEndedThemesJob } from "../../jobs/pkg-job-pool";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { restockContracts } from "../progression/contracts";
import { holidayOf, planThemeJob, whyNotAJob } from "./theme-goals";
import { convertEndedThemes } from "./theme-jobs";
import { UNLOCK_PAST_MIGRATION_ID } from "./unlock-past";

setDefaultTimeout(60_000);

const DAY = 86_400_000;
const NOW = new Date("2027-03-01T12:00:00Z");
const ENDS = new Date("2027-02-28T15:59:00Z");
const BEFORE = new Date(ENDS.getTime() - DAY);

let modules = new Map<string, mongoose.Types.ObjectId>();
let categoryId = new mongoose.Types.ObjectId();

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await ContractModel.init();
});

beforeEach(async () => {
	await clearTestDatabase();
	const rows = await LawModuleModel.insertMany(
		["kill", "play_time", "kill_skeleton", "place_bounty"].map((code) => ({
			code,
		}))
	);
	modules = new Map(rows.map((m) => [String(m.code), m._id]));
	await StoreItemModel.insertMany([
		{ legacyId: 2301, name: "Credits", quality: "Mythic", type: "Display" },
		{ legacyId: 2302, name: "XP", quality: "Mythic", type: "Display" },
	]);
	const category = await ChallengeCategoryModel.create({
		enabled: true,
		name: "Winter Brawl",
	});
	categoryId = category._id;
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const pack = (name: string, extra: Record<string, unknown> = {}) =>
	ChallengeSetModel.create({
		categoryId,
		enabled: true,
		expiresAt: ENDS,
		name,
		...extra,
	});

const challenge = (
	setId: mongoose.Types.ObjectId,
	code: string,
	name: string,
	points: number,
	extra: Record<string, unknown> = {}
) =>
	ChallengeModel.create({
		lawModuleId: modules.get(code),
		name,
		points,
		setId,
		...extra,
	});

const run = (startedAt: Date) =>
	convertEndedThemesJob.run({
		alert: () => Promise.resolve(),
		log: () => undefined,
		name: "convert-ended-themes",
		signal: new AbortController().signal,
		startedAt,
		trigger: "cron",
	}) as Promise<{ created: string[]; stocked: number }>;

describe("rules", () => {
	const plan = (over: Partial<Parameters<typeof planThemeJob>[0]>) =>
		planThemeJob({
			code: "kill",
			description: "",
			filter: { v: 1 },
			name: "Naughty List",
			points: 1500,
			...over,
		});

	test("a goal too big for a job is cut, and the texts say the new number", () => {
		expect(plan({ description: "Get 1,500 kills on Titan servers." })).toEqual({
			event: undefined,
			goal: 300,
			level: 2,
			name: "Naughty List",
			rewards: { credits: 5, xp: 2500 },
			task: "Get 300 kills on Titan servers.",
			timeLimitSeconds: 172_800,
		});
		const robots = plan({ name: "Destroy 2,020 Robots", points: 2020 });
		expect(robots.name).toBe("Destroy 300 Robots");
		expect(robots.task).toBe("Destroy 300 Robots");
		const hours = plan({
			code: "play_time",
			description: "Play 20 hours on Titan servers.",
			points: 1200,
		});
		expect(hours.goal).toBe(240);
		expect(hours.task).toBe("Play 4 hours on Titan servers.");
	});

	test("a goal that fits stays, and a small one pays little", () => {
		const small = plan({ description: "Get 25 kills.", points: 25 });
		expect(small).toMatchObject({
			goal: 25,
			rewards: { credits: 1, xp: 300 },
			task: "Get 25 kills.",
		});
		expect(plan({ name: "Eliminate Robots", points: 200 }).task).toBe(
			"Eliminate Robots: 200 kills"
		);
	});

	test("holiday goals and goals of other modes are told apart", () => {
		const map = (pattern: string) => ({
			maps: {
				any: [{ caseSensitive: false, match: "contains" as const, pattern }],
			},
			v: 1 as const,
		});
		expect(holidayOf("kill", { v: 1 })).toBeUndefined();
		expect(holidayOf("kill_skeleton", { v: 1 })).toBe("halloween");
		expect(holidayOf("collect_soul", map("mvm_ghost_town"))).toBeUndefined();
		expect(holidayOf("kill", map("koth_lakeside_event"))).toBe("halloween");
		const mode = (name: string) => ({
			gamemodes: { any: [name] },
			v: 1 as const,
		});
		expect(whyNotAJob("kill", mode("christmas wonderland"))).toContain(
			"christmas wonderland"
		);
		expect(whyNotAJob("kill", mode("*slender fortress"))).toBeNull();
		// Every mode, as the New Year pack's kills and assists.
		expect(whyNotAJob("kill", mode("*"))).toBeNull();
		expect(whyNotAJob("place_bounty", { v: 1 })).toContain("place_bounty");
	});
});

describe("job convert-ended-themes", () => {
	test("a pack ending puts its challenges in the pool once, as normal jobs", async () => {
		const set = await pack("Smissmas 2026", {
			plusMonths: 12,
			seasonKey: "smissmas-2026",
		});
		const source = await challenge(set._id, "kill", "Naughty List", 1500, {
			description: "Get 1,500 kills on Titan servers.",
		});
		await challenge(set._id, "play_time", "Home for the Holidays", 90);

		// Still running: nothing yet.
		expect((await run(BEFORE)).created).toEqual([]);

		const first = await run(NOW);
		expect([...first.created].sort()).toEqual([
			"Home for the Holidays",
			"Naughty List",
		]);
		expect(first.stocked).toBeGreaterThan(0);
		const job = await ContractModel.findOne({
			sourceChallengeId: source._id,
		}).lean();
		expect(job).toMatchObject({
			description: "From the Smissmas 2026 theme.",
			enabled: true,
			name: "Naughty List",
			origin: "theme",
		});
		const task = await ContractTaskModel.findOne({
			contractId: job?._id,
		}).lean();
		expect(task).toMatchObject({
			description: "Get 300 kills on Titan servers.",
			goal: 300,
		});
		expect(
			await ContractOfferModel.countDocuments({ contractId: job?._id })
		).toBeGreaterThan(0);
		// Credits and XP only: no theme item and no set bonus.
		expect(
			await GameContractRewardModel.countDocuments({ contractId: job?._id })
		).toBe(2);

		// Staff switch one off: the next runs write nothing and leave it off.
		await ContractModel.updateOne({ _id: job?._id }, { enabled: false });
		expect(await run(new Date(NOW.getTime() + DAY))).toMatchObject({
			created: [],
			existing: 2,
		});
		expect(await ContractModel.countDocuments({})).toBe(2);
		expect((await ContractModel.findById(job?._id).lean())?.enabled).toBe(
			false
		);
	});

	test("a holiday goal waits for its holiday; one that cannot count is skipped", async () => {
		const set = await pack("Spooky Week");
		await challenge(set._id, "kill_skeleton", "Bone Collector", 40);
		await challenge(set._id, "place_bounty", "Wanted", 1);
		await challenge(set._id, "kill", "Wonderland", 5, {
			filter: { gamemodes: { any: ["christmas wonderland"] }, v: 1 },
		});
		const report = await convertEndedThemes(NOW);
		expect(report.created).toEqual(["Bone Collector"]);
		expect(report.skipped).toHaveLength(2);
		const job = await ContractModel.findOne({ name: "Bone Collector" }).lean();
		expect(job?.event).toBe("halloween");

		await restockContracts({ now: NOW });
		expect(await ContractOfferModel.countDocuments({})).toBe(0);
		await restockContracts({ now: new Date("2027-10-20T00:00:00Z") });
		expect(await ContractOfferModel.countDocuments({})).toBeGreaterThan(0);
	});

	test("coded, event, player-made, switched-off and running packs stay out", async () => {
		const sets = await Promise.all([
			pack("Community Event", { code: "EVENT1" }),
			pack("Event Campaign", { eventId: new mongoose.Types.ObjectId() }),
			pack("Player Pack", { authorId: new mongoose.Types.ObjectId() }),
			pack("Switched Off", { enabled: false }),
			pack("Running", { expiresAt: new Date(NOW.getTime() + DAY) }),
			pack("Forever", { expiresAt: null }),
			pack("Battle Pass Week"),
		]);
		await Promise.all(
			sets.map((s) => challenge(s._id, "kill", `Kills of ${s.name}`, 20))
		);
		expect((await convertEndedThemes(NOW)).created).toEqual([]);
	});

	test("packs that ended before their end date was taken off come in too, and a taken name gets the theme's", async () => {
		const set = await pack("Goodbye 2020", { expiresAt: null });
		await challenge(set._id, "kill", "Clean Sweep", 20);
		await ContractModel.create({ name: "Clean Sweep" });
		await mongoose.connection
			.collection<{ _id: string; unexpired: unknown[] }>("data_migrations")
			.insertOne({
				_id: UNLOCK_PAST_MIGRATION_ID,
				unexpired: [
					{
						expiresAt: new Date("2021-01-31T00:00:00Z"),
						id: String(set._id),
						name: set.name,
						unlockAt: null,
					},
				],
			});
		expect((await convertEndedThemes(NOW)).created).toEqual([
			"Clean Sweep (Goodbye 2020)",
		]);
	});
});
