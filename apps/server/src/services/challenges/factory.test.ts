// Challenge Factory options on import-shaped packs (local replica set,
// throwaway database).
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { ChallengeCategoryModel, ChallengeSetModel, mongoose } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { factoryOptions } from "./factory";

setDefaultTimeout(60_000);

const root = {
	isRoot: true,
	steamId: null,
	userId: new mongoose.Types.ObjectId(),
};

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("factoryOptions", () => {
	test("lists imported packs without an unlock date (no 500)", async () => {
		const category = await ChallengeCategoryModel.create({ name: "Events" });
		const unlockAt = new Date("2026-12-01T03:41:00.000Z");
		const live = await ChallengeSetModel.create({
			categoryId: category._id,
			name: "New pack",
			unlockAt,
		});
		// The import writes unlockAt null when the legacy set_date was 0; an
		// older import left the field out. `.lean()` fills in no default.
		const pack = (name: string, dates: Record<string, null>) =>
			ChallengeSetModel.collection.insertOne({
				categoryId: category._id,
				code: "",
				enabled: false,
				name,
				uses: 0,
				usesRemaining: 0,
				...dates,
			});
		const nulls = await pack("Null dates", { expiresAt: null, unlockAt: null });
		const missing = await pack("No dates", {});

		const { sets } = await factoryOptions(root);
		const byId = (id: unknown) => sets.find((s) => s.id === String(id));
		expect(byId(live._id)).toMatchObject({
			expiresAt: null,
			unlockAt: unlockAt.toISOString(),
		});
		expect(byId(nulls.insertedId)).toMatchObject({
			expiresAt: null,
			name: "Null dates",
			unlockAt: null,
		});
		expect(byId(missing.insertedId)).toMatchObject({
			expiresAt: null,
			name: "No dates",
			unlockAt: null,
		});
	});
});
