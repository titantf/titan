// Contributor level titles (#676): a contributor at level 2 or higher holds
// exactly their level's title next to the Contributor title; new work moves
// it with no staff action. Past contributors get theirs in a silent backfill
// of its own (no "New title" notice), and a rerun changes nothing.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	AccountModel,
	mongoose,
	NotificationModel,
	RoleLevelModel,
	StoreItemModel,
} = await import("@hype/db");
await import("../../services");
const { activeTitleKeys } = await import("./grants");
const { CONTRIBUTOR_LEVEL_TITLE_KEYS } = await import(
	"./contributor-level-titles"
);
const {
	contributorLevelTitlesBackfilled,
	ensureRoleTitleDefinitions,
	ROLE_TITLE_BACKFILL_ID,
	runRoleTitleSync,
	syncRoleTitlesOf,
} = await import("./role-sync");
const { makePlayer } = await import("./testing");

type Player = Awaited<ReturnType<typeof makePlayer>>;

/** `player` linked GitHub; the sync counted this much work. */
const link = (player: Player, mergedPrs: number, completedIssues = 0) =>
	AccountModel.collection.insertOne({
		accountId: `gh-${player.steamId}`,
		contributions: mergedPrs > 0 ? [{ commits: 1, repo: "titan" }] : [],
		createdAt: new Date(),
		githubCompletedIssues: completedIssues,
		githubMergedPrs: mergedPrs,
		providerId: "github",
		updatedAt: new Date(),
		userId: player.userId,
	} as never);

const keysOf = async (player: Player) =>
	(await activeTitleKeys(player.userId)).sort();

const notices = (player: Player) =>
	NotificationModel.countDocuments({
		recipientId: player.userId,
		type: "title.granted",
	});

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
});

test("one title per level from 2 up, in the Contributor colour", async () => {
	await runRoleTitleSync();
	const items = await StoreItemModel.find(
		{ titleKey: { $in: [...CONTRIBUTOR_LEVEL_TITLE_KEYS] } },
		{ function: 1, name: 1, titleKey: 1 }
	).lean();
	const byKey = new Map(items.map((i) => [i.titleKey, i]));
	expect([...byKey.keys()].sort()).toEqual([
		"contributor.2",
		"contributor.3",
		"contributor.4",
		"contributor.5",
	]);
	expect(byKey.get("contributor.2")).toMatchObject({
		function: "8CC152",
		name: "Title: Tinkerer",
	});
	expect(byKey.get("contributor.5")?.name).toBe("Title: Architect");
});

test("past contributors get theirs silently, once", async () => {
	await mongoose.connection
		.collection<{ _id: string; at: Date; changed: number }>("data_migrations")
		.insertOne({ _id: ROLE_TITLE_BACKFILL_ID, at: new Date(), changed: 0 });
	await ensureRoleTitleDefinitions();
	const builder = await makePlayer();
	await link(builder, 5);
	const beginner = await makePlayer();
	await link(beginner, 0, 1);

	// Before this backfill the per-player sync grants only the role title.
	await syncRoleTitlesOf(builder.userId);
	expect(await keysOf(builder)).toEqual(["contributor"]);
	const before = await notices(builder);

	const first = await runRoleTitleSync();
	expect(first).toMatchObject({ backfill: false, contributorBackfill: true });
	expect(await contributorLevelTitlesBackfilled()).toBe(true);
	expect(await keysOf(builder)).toEqual(["contributor", "contributor.3"]);
	// An issue and no commit: level 1, so the Contributor title, silently too.
	expect(await keysOf(beginner)).toEqual(["contributor"]);
	expect(await notices(beginner)).toBe(0);
	expect(await notices(builder)).toBe(before);

	expect(await runRoleTitleSync()).toMatchObject({
		contributorBackfill: false,
		granted: 0,
		revoked: 0,
	});
});

test("new work swaps the level's title, unlinking takes it back", async () => {
	const player = await makePlayer();
	await link(player, 2);
	await runRoleTitleSync();
	expect(await keysOf(player)).toEqual(["contributor", "contributor.2"]);
	expect(await notices(player)).toBe(0);

	await AccountModel.updateOne(
		{ userId: player.userId },
		{ $set: { githubMergedPrs: 14 } }
	);
	expect(await runRoleTitleSync()).toMatchObject({ granted: 1, revoked: 1 });
	expect(await keysOf(player)).toEqual(["contributor", "contributor.4"]);
	expect(await notices(player)).toBe(1);

	await AccountModel.deleteOne({ userId: player.userId });
	await syncRoleTitlesOf(player.userId);
	expect(await keysOf(player)).toEqual([]);
});

test("a level staff set is the least a player has (#1431)", async () => {
	await runRoleTitleSync();
	const player = await makePlayer();
	const byHand = { role: "contributor" as const, userId: player.userId };
	await RoleLevelModel.create({
		...byHand,
		level: 3,
		reason: "Map work",
		setAt: new Date(),
		setBy: player.userId,
	});
	await syncRoleTitlesOf(player.userId);
	expect(await keysOf(player)).toEqual(["contributor", "contributor.3"]);

	// Counted work below it changes nothing; more work raises it.
	await link(player, 2);
	await syncRoleTitlesOf(player.userId);
	expect(await keysOf(player)).toEqual(["contributor", "contributor.3"]);
	await AccountModel.updateOne(
		{ userId: player.userId },
		{ $set: { githubMergedPrs: 14 } }
	);
	await syncRoleTitlesOf(player.userId);
	expect(await keysOf(player)).toEqual(["contributor", "contributor.4"]);

	await RoleLevelModel.deleteOne(byHand);
	await syncRoleTitlesOf(player.userId);
	expect(await keysOf(player)).toEqual(["contributor", "contributor.4"]);
});
