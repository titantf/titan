// Shared setup of the stats suites (stats.test.ts, statistics.test.ts): a
// throwaway database on the local replica set, raw seeding with the owning
// packages' field names, profiles and relative dates.
import { afterAll, beforeAll, beforeEach } from "bun:test";
import {
	mongoose,
	ProfileModel,
	ServerStatModel,
	StatisticsSnapshotModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { testEnvOverride } from "../../testing/test-env";
import { clearCache } from "./cache";

const DATABASE_URL =
	testEnvOverride("STATS_TEST_DATABASE_URL") ?? SERVER_TEST_DB_URL;

export const { ObjectId } = mongoose.Types;

let serial = 0;

/**
 * Raw insert (no validation/defaults) with the owning package's field names.
 * Adds a unique `number` (round/ticket numbers are unique-indexed in casino,
 * coinflip and support collections; harmless elsewhere).
 */
export async function seed(
	model: { collection: Pick<mongoose.Collection, "insertMany"> },
	docs: object[]
): Promise<void> {
	await model.collection.insertMany(
		docs.map((d) => {
			serial += 1;
			return { number: serial, ...d };
		})
	);
}

let seq = 0;
export async function makeProfile(fields: Record<string, unknown> = {}) {
	seq += 1;
	return await ProfileModel.create({
		steamId: String(76_561_198_000_000_000n + BigInt(seq)),
		userId: new ObjectId(),
		...fields,
	});
}

export const ago = (ms: number) => new Date(Date.now() - ms);

/** Connects once, then empties every collection and the stats cache before each test (register at the top level). */
export function setupStatsDatabase(): void {
	beforeAll(async () => {
		await mongoose.connect(DATABASE_URL);
		await resetTestDatabase();
		await Promise.all(
			[ProfileModel, StatisticsSnapshotModel, ServerStatModel].map((m) =>
				m.createIndexes()
			)
		);
	}, 60_000);

	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);

	beforeEach(async () => {
		clearCache();
		await Promise.all(
			Object.values(mongoose.connection.collections).map((c) =>
				c.deleteMany({})
			)
		);
	}, 30_000);
}
