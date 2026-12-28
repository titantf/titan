// The Discord post of an update (#1962): once, and also when the run that
// posts it was cut off (#3492). Nothing here reaches Discord.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";

process.env.JOBS_ENABLED = "false";

const { DiscordFeedPostModel, UpdateEntryModel } = await import("@hype/db");
const { setupTestDb } = await import("../commerce/test-helpers");
const { postToFeed } = await import("../discord-feeds/post");
const { postUpdates } = await import("./discord");

setupTestDb("updates-discord");

const WEBHOOK = "https://discord.com/api/webhooks/1/test";
const HOUR = 3_600_000;
// Today: the database deletes old posts by itself, also during a test.
const NOW = new Date();
const at = (ms: number) => new Date(NOW.getTime() + ms);

/** Discord taking every post, and what it got. */
function discord() {
	const bodies: string[] = [];
	const fetchImpl = (_url: string, init: RequestInit) => {
		bodies.push(String(init.body));
		return Promise.resolve(Response.json({ id: "42" }));
	};
	return { bodies, deps: { fetchImpl, webhook: WEBHOOK } };
}

let seq = 0;
async function update(over: Record<string, unknown> = {}) {
	seq += 1;
	const row = await UpdateEntryModel.create({
		date: at(-HOUR),
		shows: { discord: true },
		slug: `update-${seq}`,
		source: { id: `u${seq}`, kind: "titan", url: "/updates" },
		summary: "Double XP on every server until Sunday.",
		title: "Double XP",
		type: "new",
		...over,
	});
	return row._id;
}

const notedAt = async (id: unknown) =>
	(await UpdateEntryModel.findOne({ _id: id }).lean())?.discordAt;

beforeEach(async () => {
	await Promise.all([
		DiscordFeedPostModel.deleteMany({}),
		UpdateEntryModel.deleteMany({}),
	]);
});

describe("updates on Discord", () => {
	test("one that is due goes out once, a hidden or later one does not", async () => {
		const id = await update();
		const hidden = await update({ hidden: true });
		const later = await update({ date: at(HOUR) });
		const { bodies, deps } = discord();
		expect(await postUpdates(NOW, deps)).toBe(1);
		expect(await postUpdates(NOW, deps)).toBe(0);
		expect(bodies).toHaveLength(1);
		expect(bodies[0]).toContain("Double XP");
		expect(await notedAt(id)).toEqual(NOW);
		expect(await notedAt(hidden)).toBeUndefined();
		expect(await notedAt(later)).toBeUndefined();
	});

	test("a database error leaves it to the next run", async () => {
		const id = await update();
		const { bodies, deps } = discord();
		const create = spyOn(DiscordFeedPostModel, "create").mockImplementationOnce(
			(() => Promise.reject(new Error("no database"))) as never
		);
		try {
			await expect(postUpdates(NOW, deps)).rejects.toThrow("no database");
		} finally {
			create.mockRestore();
		}
		expect(await notedAt(id)).toBeUndefined();
		expect(await postUpdates(NOW, deps)).toBe(1);
		expect(bodies).toHaveLength(1);
		expect(await notedAt(id)).toEqual(NOW);
	});

	test("a run cut off after the post does not post it again", async () => {
		const id = await update();
		const { bodies, deps } = discord();
		await postToFeed("announcements", `update:${String(id)}`, {}, {}, deps);
		expect(await postUpdates(NOW, deps)).toBe(0);
		expect(bodies).toHaveLength(1);
		expect(await notedAt(id)).toEqual(NOW);
	});

	test("two runs at the same moment post it once", async () => {
		await update();
		const { bodies, deps } = discord();
		const posted = await Promise.all([
			postUpdates(NOW, deps),
			postUpdates(NOW, deps),
		]);
		expect(posted.sort()).toEqual([0, 1]);
		expect(bodies).toHaveLength(1);
	});
});
