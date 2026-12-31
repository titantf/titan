// Who may still say who invited them (#2090): 7 days from the first game on a
// server, a setting. Requires the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	GamePresenceModel,
	GameServerModel,
	mongoose,
	ProfileModel,
	ReferralModel,
	SERVERS_CONFIG_KEY,
	ServerConnectModel,
	ServersConfigModel,
	WelcomeBoostModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { updateLive } from "../servers/live-state/store";
import { referralInvite } from "./referral-invite";
import { referralRules } from "./referral-window";
import { claimReferral } from "./referrals";

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await ReferralModel.init();
}, 60_000);

beforeEach(async () => {
	await ServersConfigModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

let seq = 0;
async function player(extra: Record<string, unknown> = {}) {
	seq += 1;
	const steamId = String(76_561_198_310_000_000n + BigInt(seq));
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		name: `window-${seq}`,
		steamId,
		userId,
		...extra,
	});
	return { steamId, userId };
}

/** Raw rows: `createdAt` is the join itself, and Mongoose would set its own. */
const joined = (steamId: string, at: Date) =>
	ServerConnectModel.collection.insertOne({ createdAt: at, steamId } as never);

async function claim(
	referred: Awaited<ReturnType<typeof player>>,
	code: string
): Promise<string> {
	try {
		return (await claimReferral({ code, userId: referred.userId })).state;
	} catch (error) {
		return (error as { code: string }).code;
	}
}

describe("the time to say who invited you", () => {
	test("counts from the first game, not from the sign-up", async () => {
		const friend = await player();
		const signedUpLongAgo = await player();
		await ProfileModel.collection.updateOne(
			{ steamId: signedUpLongAgo.steamId },
			{ $set: { createdAt: daysAgo(200) } }
		);
		expect(await claim(signedUpLongAgo, friend.steamId)).toBe("waiting");

		const sixDays = await player({ lastPlayedAt: new Date() });
		await joined(sixDays.steamId, daysAgo(6));
		await joined(sixDays.steamId, new Date());
		expect(await claim(sixDays, friend.steamId)).toBe("waiting");

		const eightDays = await player({ lastPlayedAt: new Date() });
		await joined(eightDays.steamId, daysAgo(8));
		await joined(eightDays.steamId, new Date());
		expect(await claim(eightDays, friend.steamId)).toBe("NOT_NEW_ACCOUNT");
	});

	test("is a setting", async () => {
		const friend = await player();
		const eightDays = await player();
		await joined(eightDays.steamId, daysAgo(8));
		expect((await referralRules()).claimWindowMs).toBe(7 * DAY);
		await ServersConfigModel.create({
			key: SERVERS_CONFIG_KEY,
			referralClaimDays: 10,
		});
		expect((await referralRules()).claimWindowMs).toBe(10 * DAY);
		expect(await claim(eightDays, friend.steamId)).toBe("waiting");
	});

	test("is over for an account that was deleted and came back", async () => {
		const friend = await player();
		/** What a deletion leaves: the boost row, with the old account's id. */
		const boosted = (
			steamId: string,
			at: Date,
			kind: "new" | "returning" = "new"
		) =>
			WelcomeBoostModel.create({
				endsAt: new Date(at.getTime() + 7 * DAY),
				kind,
				pct: 50,
				startsAt: at,
				steamId,
				userId: new mongoose.Types.ObjectId(),
			});
		const back = await player();
		await boosted(back.steamId, daysAgo(60));
		expect(await claim(back, friend.steamId)).toBe("NOT_NEW_ACCOUNT");

		// Back after a long break: the join gave the row a new start.
		const later = await player();
		await boosted(later.steamId, new Date(), "returning");
		expect(await claim(later, friend.steamId)).toBe("NOT_NEW_ACCOUNT");

		const newPlayer = await player();
		await boosted(newPlayer.steamId, daysAgo(2));
		expect(await claim(newPlayer, friend.steamId)).toBe("waiting");
	});

	test("two new players can not invite each other", async () => {
		const [one, two] = [await player(), await player()];
		expect(await claim(one, two.steamId)).toBe("waiting");
		expect(await claim(two, one.steamId)).toBe("SELF_REFERRAL");
	});
});

describe("the page behind an invite link", () => {
	test("names who invites without the colour codes of their Steam name", async () => {
		const friend = await player({ name: "<#ef8141>Heavy" });
		expect((await referralInvite(friend.steamId)).player.name).toBe("Heavy");
	});

	test("has no server when the player left or theirs is not listed", async () => {
		const friend = await player();
		const server = await GameServerModel.create({
			address: "203.0.113.90:27015",
			enabled: false,
		});
		const visit = {
			installId: "test",
			lastSeenAt: new Date(),
			serverId: server._id,
			startedAt: new Date(),
			steamId: friend.steamId,
		};
		await GamePresenceModel.create({ ...visit, sessionId: "test:1" });
		expect((await referralInvite(friend.steamId)).server).toBeNull();
		await GamePresenceModel.updateMany({}, { $set: { endedAt: new Date() } });
		expect(await referralInvite(friend.steamId)).toMatchObject({
			code: friend.steamId,
			rules: { rewardGems: 5000 },
			server: null,
		});
	});

	test("shows the server of a public profile, never of a private one", async () => {
		const server = await GameServerModel.create({
			address: "203.0.113.91:27015",
			enabled: true,
		});
		await updateLive(server._id, (live) => {
			live.plugin.at = new Date();
			return live;
		});
		const open = await player();
		const hidden = await player({ settings: { privateProfile: true } });
		await GamePresenceModel.create(
			[open, hidden].map(({ steamId }) => ({
				installId: "test",
				lastSeenAt: new Date(),
				serverId: server._id,
				sessionId: `test:${steamId}`,
				startedAt: new Date(),
				steamId,
			}))
		);
		expect((await referralInvite(open.steamId)).server?.id).toBe(
			String(server._id)
		);
		expect(await referralInvite(hidden.steamId)).toMatchObject({
			code: hidden.steamId,
			server: null,
		});
	});
});
