// The home page names nobody who hides: the online list leaves out private
// profiles (they still count), and Titan+ and weddings follow the feed's
// privacy switches, also in `GET /api/core/activities`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { ActivityModel, mongoose, ProfileModel } = await import("@hype/db");
const { FEED_SWITCH } = await import("@hype/contracts/feed-settings");
const { createApp } = await import("../../app");
const { clearCache } = await import("../../services/stats/cache");

const app = createApp();

let seq = 0;
async function player(settings: Record<string, unknown> = {}) {
	seq += 1;
	const steamId = String(76_561_198_320_000_000n + BigInt(seq));
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		lastSeenWebAt: new Date(),
		name: `home-${seq}`,
		settings,
		status: "Web",
		steamId,
		userId,
	});
	return { name: `home-${seq}`, steamId, userId };
}
type Player = Awaited<ReturnType<typeof player>>;

const plus = (who: Player) =>
	ActivityModel.create({
		actorId: who.userId,
		payload: { amountCents: 500, currency: "SGD", months: 1 },
		type: "plus.purchase",
		visibility: "public",
	});
const couple = (type: string, roles: [string, string], who: [Player, Player]) =>
	ActivityModel.create({
		actorId: who[0].userId,
		payload: Object.fromEntries(
			roles.map((role, i) => [
				role,
				{ name: who[i]?.name, steamId: who[i]?.steamId },
			])
		),
		type,
		visibility: "public",
	});

async function read<T>(path: string): Promise<T> {
	clearCache("core:home");
	const res = await app.request(path);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
}

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([ActivityModel.init(), ProfileModel.init()]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
});

describe("the home page and private players", () => {
	test("the online list leaves them out, the count does not", async () => {
		const open = await player();
		const hidden = await player({ privateProfile: true });
		const { online } = await read<{
			online: { count: number; users: { steamId: string }[] };
		}>("/api/core/home");
		const listed = online.users.map((user) => user.steamId);
		expect(listed).toContain(open.steamId);
		expect(listed).not.toContain(hidden.steamId);
		expect(online.count).toBe(listed.length + 1);
	});

	test("Titan+, weddings and divorces show only with everybody's consent", async () => {
		const open = await player();
		const hidden = await player({ privateProfile: true });
		const noPlus = await player({ [FEED_SWITCH.plus_donation]: false });
		const noWedding = await player({ [FEED_SWITCH.marriage]: false });
		const wedding = ["accepter", "proposer"] as [string, string];
		const divorce = ["player", "partner"] as [string, string];
		const shown = [
			await plus(open),
			await couple("social.wedding", wedding, [open, noPlus]),
			await couple("social.divorce", divorce, [noPlus, open]),
			// Other news stays as it was.
			await ActivityModel.create({
				actorId: hidden.userId,
				payload: { number: 1 },
				type: "casino.safe.unlocked",
				visibility: "public",
			}),
		].map((row) => String(row._id));
		await plus(hidden);
		await plus(noPlus);
		await couple("social.wedding", wedding, [open, hidden]);
		await couple("social.wedding", wedding, [noWedding, open]);
		await couple("social.divorce", divorce, [open, hidden]);

		const { items } = await read<{ items: { id: string }[] }>(
			"/api/core/activities?limit=20"
		);
		expect(items.map((item) => item.id).sort()).toEqual(shown.toSorted());
		const { activities } = await read<{ activities: { id: string }[] }>(
			"/api/core/home"
		);
		expect(activities.map((item) => item.id).sort()).toEqual(shown.toSorted());
	});
});
