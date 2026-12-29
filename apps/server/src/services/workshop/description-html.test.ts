// bun test apps/server/src/services/workshop/description-html.test.ts
// Players named in the texts of old votes and submissions, in a throwaway
// database.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createDb, mongoose, ProfileModel, VoteModel } from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { descriptionHtml } from "./description-html";
import { getVoteDetail } from "./vote-queries";

const STEAM_ID = "76561198000000042";
const TEXT = "As suggested by @4821, and by @999999.";

beforeAll(async () => {
	await createDb({ DATABASE_URL: SERVER_TEST_DB_URL, NODE_ENV: "test" });
	await resetTestDatabase();
	await ProfileModel.create({
		legacyId: 4821,
		name: "Old Friend",
		steamId: STEAM_ID,
		userId: new mongoose.Types.ObjectId(),
	});
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("descriptionHtml", () => {
	test("an old text names the player behind a number", async () => {
		const html = await descriptionHtml({ legacyId: 7 }, TEXT);
		expect(html).toContain(`href="/u/${STEAM_ID}"`);
		expect(html).toContain("@Old Friend");
		expect(html).not.toContain("@4821");
		// Nobody has this number: it stays as typed.
		expect(html).toContain("@999999");
	});

	test("a new text keeps a number as typed", async () => {
		expect(await descriptionHtml({}, TEXT)).toContain("@4821");
	});

	test("the page of an old vote shows the name", async () => {
		const vote = await VoteModel.create({
			description: TEXT,
			legacyId: 7,
			title: "Seeded",
			userId: new mongoose.Types.ObjectId(),
		});
		const detail = await getVoteDetail(String(vote._id), null, {
			countView: false,
		});
		expect(detail.vote.descriptionHtml).toContain("@Old Friend");
		expect(detail.vote.description).toBe(TEXT);
	});
});
