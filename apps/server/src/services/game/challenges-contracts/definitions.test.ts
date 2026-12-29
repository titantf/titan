// The Campaign's definitions are in memory once for all players (#4613), and
// still what the database says at every call, however it was written.
import { expect, spyOn, test } from "bun:test";

import {
	ChallengeModel,
	ChallengeSetModel,
	LawModuleModel,
	mongoose,
} from "@hype/db";
import { ChallengesSectionSchema } from "@hype/game-contract";

import {
	A,
	counters,
	type Id,
	join,
	result,
	sectionOf,
	seedChallenges,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";
import { campaignDefinitions } from "./definitions";

setupSuite();

/** The note in a name that says who counts. */
const NOTE = / \(.*\)$/;

async function namesIn(): Promise<string[]> {
	const { challenges } = await campaignDefinitions();
	return [...challenges.values()].map((c) => c.name).sort();
}

/** The names the game gets, in its order. */
async function listed(): Promise<string[]> {
	const snap = await suite.sim.snapshot(A, { sections: ["challenges"] });
	const { items } = ChallengesSectionSchema.parse(
		sectionOf(snap, "challenges")
	);
	return items.map((item) => item.name.replace(NOTE, ""));
}

test("lists and points read the definitions once while nothing changes", async () => {
	const { u1 } = await seedChallenges(await join(A), A);
	const first = await campaignDefinitions();
	const read = spyOn(ChallengeModel, "find");
	try {
		expect(await listed()).toHaveLength(2);
		const points = await result(counters(A, { [`challenge:${u1}`]: 3 }));
		expect(points?.status).toBe("applied");
		expect(await campaignDefinitions()).toBe(first);
		expect(read).not.toHaveBeenCalled();
	} finally {
		read.mockRestore();
	}
});

test("points right after a change count: an event's transaction reads them", async () => {
	const { u1 } = await seedChallenges(await join(A), A);
	counters(A, { [`challenge:${u1}`]: 3 });
	// Nobody has read the new definitions before this event does.
	const { results } = await suite.sim.flush();
	const statuses = [...results.values()].map((one) => one.status);
	expect(statuses).toEqual(["applied"]);
});

test("a change shows at once, also one written past the models", async () => {
	const { set } = await seedChallenges(await join(A), A);
	expect(await namesIn()).toEqual(["Alpha Kills", "Beta Damage"]);
	const alpha = { name: "Alpha Kills" };

	// The same number of letters and no new `updatedAt`.
	await ChallengeModel.collection.updateOne(alpha, {
		$set: { name: "Gamma Kills" },
	});
	expect(await namesIn()).toEqual(["Beta Damage", "Gamma Kills"]);

	const ends = new Date("2030-01-01T00:00:00Z");
	await ChallengeSetModel.collection.updateOne(
		{ _id: set._id },
		{ $set: { expiresAt: ends } }
	);
	const { modules, sets } = await campaignDefinitions();
	expect(sets.get(String(set._id))?.expiresAt).toEqual(ends);
	expect([...modules.values()].sort()).toEqual(["damage", "kill"]);

	await LawModuleModel.updateOne({ code: "damage" }, { code: "heal" });
	await ChallengeModel.deleteOne({ name: "Gamma Kills" });
	const now = await campaignDefinitions();
	expect([...now.modules.values()].sort()).toEqual(["heal", "kill"]);
	expect(now.challenges.size).toBe(1);
});

test("a call during a check does not miss what was saved before it", async () => {
	await seedChallenges(await join(A), A);
	const early = campaignDefinitions();
	await ChallengeModel.updateOne(
		{ name: "Beta Damage" },
		{ name: "Delta Damage" }
	);
	const late = await Promise.all([namesIn(), namesIn(), namesIn()]);
	await early;
	for (const names of late) {
		expect(names).toContain("Delta Damage");
	}
});

test("an event reads them outside its transaction, also when they are new", async () => {
	await seedChallenges(await join(A), A);
	await mongoose.connection.transaction(async () => {
		await ChallengeModel.updateOne(
			{ name: "Alpha Kills" },
			{ name: "Not Saved Yet" }
		);
		// Every player gets this copy: only what is committed is in it.
		expect(await namesIn()).toEqual(["Alpha Kills", "Beta Damage"]);
	});
	expect(await namesIn()).toEqual(["Beta Damage", "Not Saved Yet"]);
});

test("the list is by name, and a new name moves its place", async () => {
	const { set } = await seedChallenges(await join(A), A);
	expect(await listed()).toEqual(["Alpha Kills", "Beta Damage"]);

	await ChallengeModel.updateOne(
		{ name: "Alpha Kills" },
		{ name: "Zeta Kills" }
	);
	expect(await listed()).toEqual(["Beta Damage", "Zeta Kills"]);

	const one = { points: 1, setId: set._id as Id };
	await ChallengeModel.insertMany(
		["beta damage", "Beta Damage", "Ärger", "10 Kills", "9 Kills"].map(
			(name) => ({ ...one, name })
		)
	);
	const { challenges, places } = await campaignDefinitions();
	const all = [...challenges.values()];
	for (const a of all) {
		for (const b of all) {
			const place = (places.get(a) ?? -1) - (places.get(b) ?? -1);
			expect(Math.sign(place)).toBe(Math.sign(a.name.localeCompare(b.name)));
		}
	}
});
