// What account deletion does with a marriage: the partner is free again, open
// proposals go, and a second deletion does not trip over the first one.
//
// Run: bun test src/services/core/account-data/weddings.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { ActivityModel, MarriageModel, MarriageProposalModel, mongoose } =
	await import("@hype/db");
await import("../../../services");
const { proposeMarriage } = await import("../../chat/weddings");
const { eraseAccount } = await import("./delete");

const newId = () => new mongoose.Types.ObjectId();

interface Player {
	name: string;
	steamId: string;
	userId: ReturnType<typeof newId>;
}

let seq = 0;
function player(name: string): Player {
	seq += 1;
	return {
		name,
		steamId: String(76_561_198_650_000_000n + BigInt(seq)),
		userId: newId(),
	};
}

const erase = ({ steamId, userId }: Player) =>
	eraseAccount({ steamId, userId });

const propose = (proposer: Player, partner: Player) =>
	proposeMarriage({ at: new Date(), partner, proposer, server: "Test" });

/** `source` proposed, `target` said yes. */
async function marry(source: Player, target: Player) {
	expect(await propose(source, target)).toBe("ok");
	expect(await propose(target, source)).toBe("accepted");
}

/** Both SteamIDs of every couple left. */
const couples = async () =>
	(await MarriageModel.find().sort({ _id: 1 }).lean()).map((row) => [
		row.sourceSteamId,
		row.targetSteamId,
	]);

beforeAll(async () => {
	await resetTestDatabase();
	// The unique indexes are part of what is tested.
	await Promise.all([MarriageModel.init(), MarriageProposalModel.init()]);
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		ActivityModel.collection.deleteMany({}),
		MarriageModel.collection.deleteMany({}),
		MarriageProposalModel.collection.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a deleted account", () => {
	test("leaves its partner free to marry again", async () => {
		const [gone, partner, next] = [
			player("Vanished"),
			player("Partner"),
			player("Next"),
		];
		await marry(gone, partner);

		const tally = await erase(gone);
		expect(tally.failed).toEqual([]);
		expect(tally.deleted.marriages).toBe(1);
		expect(await couples()).toEqual([]);
		expect(await ActivityModel.countDocuments({ type: "social.divorce" })).toBe(
			0
		);

		await marry(partner, next);
		expect(await couples()).toEqual([[partner.steamId, next.steamId]]);
	});

	test("does not stop the next one on the same side of a couple", async () => {
		const [first, second] = [player("First"), player("Second")];
		const [a, b, c, d] = [player("A"), player("B"), player("C"), player("D")];
		await marry(first, a);
		await marry(second, b);
		await marry(c, d);

		expect((await erase(first)).failed).toEqual([]);
		expect((await erase(second)).failed).toEqual([]);
		expect(await couples()).toEqual([[c.steamId, d.steamId]]);
	});

	test("takes the proposals from and to it along", async () => {
		const [gone, a, b, c] = [
			player("Vanished"),
			player("A"),
			player("B"),
			player("C"),
		];
		expect(await propose(gone, a)).toBe("ok");
		expect(await propose(b, gone)).toBe("ok");
		expect(await propose(c, a)).toBe("ok");

		const tally = await erase(gone);
		expect(tally.failed).toEqual([]);
		expect(tally.deleted.marriage_proposals).toBe(2);
		const left = await MarriageProposalModel.find().lean();
		expect(left.map((row) => row.sourceSteamId)).toEqual([c.steamId]);
	});

	test("frees the partner of an account that was deleted earlier", async () => {
		const [stuck, gone] = [player("Stuck"), player("Vanished")];
		// What a deletion left before: the couple with one side empty.
		await MarriageModel.collection.insertOne({
			score: 5,
			seconds: 60,
			since: new Date(),
			sourceSteamId: "",
			targetSteamId: stuck.steamId,
		});

		expect((await erase(gone)).failed).toEqual([]);
		expect(await couples()).toEqual([]);
	});
});
