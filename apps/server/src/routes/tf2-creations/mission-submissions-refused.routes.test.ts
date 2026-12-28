// HTTP checks of "Submit for review" (/api/tf2/creations/missions/:slug/
// submission, #1490): who may not send a mission in, and which bodies, files
// and names the server refuses. Sending itself: ./mission-submissions.routes.
// test.ts.
import { describe, expect, test } from "bun:test";
import { MISSION_SUBMISSIONS_OPEN_MAX } from "@hype/contracts/mission-submissions";

import { ban, db, makeUser, NO_SUCH_SLUG, ok } from "./testing/kit";
import {
	ENTRY,
	GOOD,
	makeMaker,
	read,
	refusal,
	registerSubmissionsSuite,
	save,
	sent,
	state,
	submit,
	takeBack,
} from "./testing/mission-submissions";

const { ServerMissionModel, WorkshopSubmissionModel } = db;

registerSubmissionsSuite();

describe("who may", () => {
	test("only the signed-in maker", async () => {
		const [maker, other] = await Promise.all([makeMaker(), makeMaker()]);
		const hidden = await save(maker);
		const shown = await save(maker, { visibility: "public" });
		await refusal(await submit(null, hidden), 401, "UNAUTHORIZED");
		await refusal(await submit(other, hidden), 404, "NOT_FOUND");
		await refusal(await submit(other, shown), 403, "FORBIDDEN");
		await refusal(await submit(maker, NO_SUCH_SLUG), 404, "NOT_FOUND");
		await sent(maker, shown);
		await refusal(await read(other, shown), 403, "FORBIDDEN");
		await refusal(await takeBack(other, shown), 403, "FORBIDDEN");
	});

	test("not a banned player", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		await ban(maker);
		await refusal(await submit(maker, slug), 403, "FORBIDDEN");
		expect(await WorkshopSubmissionModel.countDocuments({})).toBe(0);
	});

	test("not with fewer gems than the Workshop asks for", async () => {
		const maker = await makeMaker(9);
		const slug = await save(maker);
		await refusal(await submit(maker, slug), 403, "NOT_ENOUGH_GEMS");
		expect(await WorkshopSubmissionModel.countDocuments({})).toBe(0);
	});

	test("not with too many in review", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		await Promise.all(
			Array.from({ length: MISSION_SUBMISSIONS_OPEN_MAX }, (_, n) =>
				WorkshopSubmissionModel.create({
					mission: {
						missionId: new db.mongoose.Types.ObjectId(),
						submittedAt: new Date(),
						version: 1,
					},
					result: n % 2 === 0 ? "pending" : "changes",
					title: "Other",
					type: "Mission",
					userId: maker.id,
				})
			)
		);
		await refusal(await submit(maker, slug), 409, "TOO_MANY_OPEN");
		await WorkshopSubmissionModel.updateOne(
			{ userId: maker.id },
			{ $set: { result: "closed" } }
		);
		await sent(maker, slug);
	});

	test("not with too many in review when two are sent at the same moment", async () => {
		const maker = await makeMaker();
		const slugs = [
			await save(maker, { name: "First" }),
			await save(maker, { name: "Second" }),
		];
		await Promise.all(
			Array.from({ length: MISSION_SUBMISSIONS_OPEN_MAX - 1 }, () =>
				WorkshopSubmissionModel.create({
					mission: {
						missionId: new db.mongoose.Types.ObjectId(),
						submittedAt: new Date(),
						version: 1,
					},
					result: "pending",
					title: "Other",
					type: "Mission",
					userId: maker.id,
				})
			)
		);
		const answers = await Promise.all(slugs.map((slug) => submit(maker, slug)));
		expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
		const refused = answers.find(({ status }) => status === 409);
		await refusal(refused as Response, 409, "TOO_MANY_OPEN");
		expect(
			await WorkshopSubmissionModel.countDocuments({ userId: maker.id })
		).toBe(MISSION_SUBMISSIONS_OPEN_MAX);
	});
});

describe("what the form must have", () => {
	const { tier: _tier, ...noTier } = ENTRY;
	const BAD: [what: string, body: unknown][] = [
		["nothing", {}],
		["no title", { ...ENTRY, title: " " }],
		["no difficulty", noTier],
		["a difficulty nobody knows", { ...ENTRY, tier: "impossible" }],
		["a file", { ...ENTRY, popfile: GOOD }],
		["a picture that is a script", { ...ENTRY, thumbnail: "javascript:x()" }],
	];
	for (const [what, body] of BAD) {
		test(what, async () => {
			const maker = await makeUser();
			const slug = await save(maker);
			expect((await submit(maker, slug, body)).status).toBe(400);
			expect(await WorkshopSubmissionModel.countDocuments({})).toBe(0);
		});
	}
});

describe("what the checks refuse", () => {
	const inWave = (inner: string) =>
		`WaveSchedule { Wave { WaveSpawn { Where spawnbot TotalCount 4 TFBot { Class Scout ${inner} } } } }`;
	const REFUSED: [what: string, pop: string, says: string][] = [
		["a script", 'WaveSchedule { LuaScript "x()" }', "cannot run scripts"],
		["a map input", inWave("SpawnTemplate boom"), "cannot spawn things"],
		["a file of the server", `#base ../cfg/x.cfg\n${GOOD}`, "robot_giant.pop"],
		["an unknown key", inWave("Whatever 1"), "not a key"],
		["no waves", "WaveSchedule { StartingCurrency 400 }", "one wave"],
		["a file that does not read", "WaveSchedule {", ""],
	];
	for (const [what, pop, says] of REFUSED) {
		test(what, async () => {
			const maker = await makeMaker();
			const slug = await save(maker, { pop });
			const messages = await refusal(
				await submit(maker, slug),
				422,
				"MISSION_NEEDS_FIXES"
			);
			expect(messages.join("\n")).toContain(says);
			expect(messages.length).toBeGreaterThan(0);

			// The form shows the same before it is filled in.
			const { checks, submission } = await state(maker, slug);
			expect(submission).toBeNull();
			expect(
				checks
					.filter(({ level }) => level === "error")
					.map(({ message }) => message)
			).toEqual(messages);
		});
	}

	test("a name too long for a file", async () => {
		const maker = await makeMaker();
		const slug = await save(maker, { name: "a".repeat(60) });
		const [message] = await refusal(
			await submit(maker, slug),
			422,
			"MISSION_NEEDS_FIXES"
		);
		expect(message).toContain("too long");
	});
});

describe("the name of the file", () => {
	const stored = {
		bytes: GOOD.length,
		label: "Night shift",
		map: "mvm_decoy",
		popfile: GOOD,
		sha256: "0".repeat(64),
		source: "maker" as const,
		tier: "other",
		waves: 1,
	};

	test("not that of a mission that ships with the servers", async () => {
		const maker = await makeMaker();
		const slug = await save(maker, { name: "Advanced" });
		await refusal(await submit(maker, slug), 409, "MISSION_NAME_TAKEN");
		const [first] = (await state(maker, slug)).checks;
		expect(first).toMatchObject({
			level: "error",
			message: expect.stringContaining("mvm_decoy_advanced"),
		});
	});

	test("not that of another mission in the pools", async () => {
		const [maker, other] = await Promise.all([makeMaker(), makeMaker()]);
		const slug = await save(maker);
		await ServerMissionModel.create({
			...stored,
			makerId: other.id,
			name: "MVM_decoy_Night_Shift",
		});
		await refusal(await submit(maker, slug), 409, "MISSION_NAME_TAKEN");

		// Another mission of the same maker: it would replace that one's file.
		const twin = await sent(maker, await save(maker, { name: "Twin" }));
		await ServerMissionModel.deleteMany({});
		await ServerMissionModel.create({
			...stored,
			makerId: maker.id,
			name: "mvm_decoy_night_shift",
			submissionId: twin.id,
		});
		await refusal(await submit(maker, slug), 409, "MISSION_NAME_TAKEN");
	});

	test("its own file in the pools does not stop a new version", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const { id } = await sent(maker, slug);
		await ServerMissionModel.create({
			...stored,
			makerId: maker.id,
			name: "mvm_decoy_night_shift",
			submissionId: id,
		});
		await ok(await takeBack(maker, slug));
		expect(await sent(maker, slug)).toMatchObject({ id, version: 2 });
	});
});
