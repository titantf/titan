// HTTP checks of "Submit for review" (/api/tf2/creations/missions/:slug/
// submission, #1490, #1531): that it makes a Workshop submission with the
// saved file frozen in it, that a new version keeps that one submission, and
// taking it back. Who may not, and what is refused: ./mission-submissions-
// refused.routes.test.ts.
import { describe, expect, test } from "bun:test";

import { call, db, ISO, ok } from "./testing/kit";
import {
	ENTRY,
	GOOD,
	kind,
	makeMaker,
	refusal,
	registerSubmissionsSuite,
	save,
	sent,
	staffDecide,
	state,
	submit,
	takeBack,
} from "./testing/mission-submissions";

const {
	ProfileModel,
	ServerMissionModel,
	WorkshopChangelogModel,
	WorkshopImageModel,
	WorkshopSubmissionModel,
} = db;

registerSubmissionsSuite();

const shot = (name: string) => ({
	description: "",
	title: name,
	url: `https://img.test/${name}.png`,
});
const changelog = async (workshopId: string) =>
	(
		await WorkshopChangelogModel.find({ workshopId })
			.sort({ createdAt: 1, _id: 1 })
			.lean()
	).map(({ description, title }) => [title, description]);
const pictures = async (workshopId: string) =>
	(
		await WorkshopImageModel.find({ workshopId }).sort({ position: 1 }).lean()
	).map(({ title }) => title);

describe("sending a mission in", () => {
	test("makes a Workshop submission with the file the server wrote", async () => {
		const maker = await makeMaker();
		const slug = await save(maker, { pop: `// my notes\n${GOOD}` });
		const screenshots = [shot("one"), shot("two")];
		const submission = await sent(maker, slug, { ...ENTRY, screenshots });
		expect(submission).toMatchObject({
			allowCopy: true,
			approvedVersion: null,
			decidedAt: null,
			map: "mvm_decoy",
			missionName: "mvm_decoy_night_shift",
			name: "Night shift",
			needsRafmod: false,
			reason: null,
			result: "pending",
			submittedAt: expect.stringMatching(ISO),
			tier: "expert",
			title: "The night shift",
			version: 1,
			waves: 1,
		});
		expect(submission).not.toHaveProperty("popfile");

		const row = await WorkshopSubmissionModel.findById(submission.id)
			.select("+mission.popfile")
			.lean();
		expect(row).toMatchObject({
			author: true,
			description: ENTRY.description,
			missionTypes: ["Expert"],
			result: "pending",
			steamId: maker.steamId,
			tags: ["night"],
			thumbnail: ENTRY.thumbnail,
			title: "The night shift",
			type: "Mission",
		});
		expect(String(row?.userId)).toBe(maker.id);
		expect(row?.mission?.popfile).toContain("WaveSchedule");
		expect(row?.mission?.popfile).not.toContain("my notes");
		expect(await pictures(submission.id)).toEqual(["one", "two"]);
		expect((await changelog(submission.id)).map(([title]) => title)).toEqual([
			"Submission Created",
		]);
		// Ten gems are needed, none are taken.
		const profile = await ProfileModel.findOne({ userId: maker.id }).lean();
		expect(profile?.gems).toBe(10);
	});

	test("GET has the checks before, and what was filled in after", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const before = await state(maker, slug);
		expect(before).toMatchObject({ entry: null, submission: null });
		expect(before.checks.filter(({ level }) => level === "error")).toEqual([]);

		const submission = await sent(maker, slug, {
			...ENTRY,
			note: "Not part of the entry",
			screenshots: [shot("one")],
		});
		expect(await state(maker, slug)).toEqual({
			checks: before.checks,
			entry: { ...ENTRY, screenshots: [shot("one")] },
			submission,
		});
	});

	test("later edits of the saved mission change nothing", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		await sent(maker, slug);
		await ok(
			await call("PATCH", `/${slug}`, maker, {
				body: { name: "Late shift" },
				kind,
			})
		);
		const { submission } = await state(maker, slug);
		expect(submission?.missionName).toBe("mvm_decoy_night_shift");
	});

	test("two at once make one submission", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const both = await Promise.all([submit(maker, slug), submit(maker, slug)]);
		expect(both.map((res) => res.status).sort()).toEqual([201, 409]);
		expect(await WorkshopSubmissionModel.countDocuments({})).toBe(1);
		expect(await WorkshopChangelogModel.countDocuments({})).toBe(1);
	});
});

describe("a new version", () => {
	test("not while it waits for staff", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		await sent(maker, slug);
		await refusal(await submit(maker, slug), 409, "ALREADY_WAITING");
	});

	test("after changes it replaces the file, texts and pictures", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const first = await sent(maker, slug, {
			...ENTRY,
			screenshots: [shot("one"), shot("two")],
		});
		await staffDecide("changes", { remarks: "Add a wave" });
		expect((await state(maker, slug)).submission).toMatchObject({
			decidedAt: expect.stringMatching(ISO),
			reason: "Add a wave",
			result: "changes",
		});

		await ok(
			await call("PATCH", `/${slug}`, maker, {
				body: { name: "Late shift" },
				kind,
			})
		);
		const second = await sent(maker, slug, {
			...ENTRY,
			note: "One more wave",
			screenshots: [shot("three")],
			tier: "normal",
			title: "The late shift",
		});
		expect(second).toMatchObject({
			decidedAt: null,
			id: first.id,
			missionName: "mvm_decoy_late_shift",
			reason: null,
			result: "pending",
			tier: "normal",
			title: "The late shift",
			version: 2,
		});
		expect(await pictures(first.id)).toEqual(["three"]);
		expect((await changelog(first.id)).at(-1)).toEqual([
			"Version 2",
			"One more wave",
		]);
		const row = await WorkshopSubmissionModel.findById(first.id).lean();
		expect(row?.missionTypes).toEqual(["Normal"]);
	});

	test("an approved one stays approved while the next waits", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const first = await sent(maker, slug);
		await staffDecide("accepted", { "mission.approvedVersion": 1 });
		expect(await sent(maker, slug)).toMatchObject({
			approvedVersion: 1,
			id: first.id,
			result: "pending",
			version: 2,
		});
	});

	test("remembers the file name of the version that staff approved", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const { id } = await sent(maker, slug);
		const names = async () => {
			const row = await WorkshopSubmissionModel.findById(id).lean();
			return [row?.mission?.missionName, row?.mission?.approvedName];
		};
		await staffDecide("accepted", { "mission.approvedVersion": 1 });
		await ok(
			await call("PATCH", `/${slug}`, maker, {
				body: { name: "Late shift" },
				kind,
			})
		);
		const both = ["mvm_decoy_late_shift", "mvm_decoy_night_shift"];
		await sent(maker, slug);
		expect(await names()).toEqual(both);
		// Version 2 was never approved, so its name does not take that place.
		await staffDecide("closed_mod");
		await sent(maker, slug);
		expect(await names()).toEqual(both);
	});

	test("a new title keeps the file name that the servers have", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const first = await sent(maker, slug);
		await staffDecide("accepted", { "mission.approvedVersion": 1 });
		const onServers = await ServerMissionModel.create({
			bytes: 1,
			label: "Night shift",
			makerId: maker.id,
			map: "mvm_decoy",
			name: "mvm_decoy_night_shift",
			popfile: GOOD,
			sha256: "a".repeat(64),
			source: "maker",
			submissionId: first.id,
			tier: "expert",
			waves: 1,
		});
		await ok(
			await call("PATCH", `/${slug}`, maker, {
				body: { name: "Late shift" },
				kind,
			})
		);
		expect(await sent(maker, slug)).toMatchObject({
			missionName: "mvm_decoy_night_shift",
			name: "Late shift",
			version: 2,
		});

		// On another map it is another mission.
		await ok(await takeBack(maker, slug));
		await onServers.updateOne({ map: "mvm_bigrock" });
		expect(await sent(maker, slug)).toMatchObject({
			missionName: "mvm_decoy_late_shift",
			version: 3,
		});
	});

	test("after a decline, with the same page and without new gems", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const first = await sent(maker, slug);
		await staffDecide("closed_mod");
		await ProfileModel.updateOne({ userId: maker.id }, { $set: { gems: 0 } });
		expect(await sent(maker, slug)).toMatchObject({ id: first.id, version: 2 });
		expect(await WorkshopSubmissionModel.countDocuments({})).toBe(1);
	});

	test("never of one that staff removed", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		await sent(maker, slug);
		await staffDecide("closed_mod", { deleted: true });
		await refusal(await submit(maker, slug), 403, "FORBIDDEN");
		const { checks, entry, submission } = await state(maker, slug);
		expect([entry, submission]).toEqual([null, null]);
		expect(checks).toEqual([
			{ level: "error", message: expect.stringContaining("removed") },
		]);
	});
});

describe("taking it back", () => {
	test("closes it; its page stays for the next version", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		await refusal(await takeBack(maker, slug), 404, "NOT_FOUND");
		const first = await sent(maker, slug);
		expect(await ok<{ ok: boolean }>(await takeBack(maker, slug))).toEqual({
			ok: true,
		});
		expect((await state(maker, slug)).submission).toMatchObject({
			id: first.id,
			result: "closed",
		});
		await refusal(await takeBack(maker, slug), 404, "NOT_FOUND");
		expect(await sent(maker, slug)).toMatchObject({ id: first.id, version: 2 });
	});

	test("also after changes", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		await sent(maker, slug);
		await staffDecide("changes", { remarks: "Add a wave" });
		await ok(await takeBack(maker, slug));
		expect((await state(maker, slug)).submission).toMatchObject({
			reason: null,
			result: "closed",
		});
	});

	test("a deleted mission leaves review with it", async () => {
		const maker = await makeMaker();
		const waiting = await save(maker);
		const { id } = await sent(maker, waiting);
		expect((await call("DELETE", `/${waiting}`, maker, { kind })).status).toBe(
			204
		);
		const doc = await WorkshopSubmissionModel.findById(id).lean();
		expect(doc).toMatchObject({ result: "closed" });
	});

	test("an approved one stays when the saved mission is deleted", async () => {
		const maker = await makeMaker();
		const slug = await save(maker);
		const { id } = await sent(maker, slug);
		await staffDecide("accepted");
		await call("DELETE", `/${slug}`, maker, { kind });
		const doc = await WorkshopSubmissionModel.findById(id).lean();
		expect(doc).toMatchObject({ result: "accepted" });
	});

	for (const result of ["accepted", "closed_mod"] as const) {
		test(`not when it is ${result}`, async () => {
			const maker = await makeMaker();
			const slug = await save(maker);
			await sent(maker, slug);
			await staffDecide(result);
			await refusal(await takeBack(maker, slug), 404, "NOT_FOUND");
			expect((await state(maker, slug)).submission?.result).toBe(result);
		});
	}
});
