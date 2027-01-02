// A change of a setting on the website reaches a player who is on a game
// server, without a reconnect (issue #668), and a change in the game reaches
// the website. The real app, the test database and its change streams, with the
// calls titan-api makes: a held `POST /players:revs` is answered by the change,
// and `GET /players/:id/snapshot` then has the value TitanAPI_GetSetting reads
// (the plugin's half: scripts/game/settings-live.test.ts).
import {
	afterAll,
	afterEach,
	beforeAll,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac } from "node:crypto";
import type {
	PlayerSettingsPatch,
	PlayerSettingsResponse,
} from "@hype/contracts/player-settings";
import { ProfileModel } from "@hype/db";
import {
	GameSettingsPatchSchema,
	RevsResponseSchema,
} from "@hype/game-contract";

const { setupGameTests } = await import("../../services/game/testing/setup");
const { createSimServer } = await import("../../services/game/testing/sim");

const app = await setupGameTests();
const { ENV } = await import("../../env.server");
const { auth } = await import("../../services");
const { startRevWatcher } = await import(
	"../../services/game/core/rev-watcher"
);
const { wakeListenerCount } = await import(
	"../../services/game/long-poll/wake"
);
const { liveFeedState, startLive, stopLive } = await import(
	"../../services/live/runtime"
);
const { sleep } = await import("../../services/live/test-helpers");
const { openLongPolls } = await import("./auth");

const PATH = "/api/core/player-settings";
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
/** Every class and weapon slot, OWN_ALL of titan-robotweapons/own-rules.sp. */
const EVERY_SLOT = 134_217_727;

type Sim = Awaited<ReturnType<typeof createSimServer>>;
let players = 0;
let watcher: Awaited<ReturnType<typeof startRevWatcher>> = null;

/** A new player in a session on a game server and signed in on the website, with Titan+. */
async function playing() {
	players += 1;
	const steamId = String(76_561_198_320_000_000n + BigInt(players));
	const sim = await createSimServer(app);
	const sessionId = sim.connect(steamId, "Alice");
	await sim.flush();
	const profile = await ProfileModel.findOneAndUpdate(
		{ steamId },
		{ $set: { plusUntil: new Date(Date.now() + 24 * 3600 * 1000) } },
		{ returnDocument: "after" }
	).lean();
	if (!profile?.userId) {
		throw new Error("no profile");
	}
	const { internalAdapter } = await auth.$context;
	const { token } = await internalAdapter.createSession(String(profile.userId));
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(token)
		.digest("base64");
	const headers = {
		"content-type": "application/json",
		cookie: `hype.session_token=${encodeURIComponent(`${token}.${signature}`)}`,
		origin: ORIGIN,
	};
	const site = async (patch?: PlayerSettingsPatch) => {
		const res = await app.request(PATH, {
			...(patch ? { body: JSON.stringify(patch) } : {}),
			headers,
			method: patch ? "PATCH" : "GET",
		});
		expect(res.status).toBe(200);
		return (await res.json()) as PlayerSettingsResponse;
	};
	return { sessionId, sim, site, steamId };
}

/** The call titan-api makes for its players: the rev of their settings, and the cursor for the next one. */
async function settingsRev(sim: Sim, steamId: string, query = "") {
	const res = await sim.request("POST", `/players:revs${query}`, {
		steamIds: [steamId],
	});
	expect(res.status).toBe(200);
	const { cursor, revs } = RevsResponseSchema.parse(await res.json());
	return { cursor, rev: revs[steamId]?.settings ?? "" };
}

/**
 * As titan-api does: one held call after the other, until one brings a newer
 * rev of the settings. Null when none came within ten seconds.
 */
async function newerRev(
	sim: Sim,
	steamId: string,
	known: { cursor: string | undefined; rev: string }
): Promise<string | null> {
	const deadline = Date.now() + 10_000;
	let { cursor } = known;
	while (Date.now() < deadline) {
		// biome-ignore lint/performance/noAwaitInLoops: each call goes on where the last one ended
		const answer = await settingsRev(
			sim,
			steamId,
			`?wait=5&since=${cursor ?? ""}`
		);
		if (answer.rev > known.rev) {
			return answer.rev;
		}
		({ cursor } = answer);
	}
	return null;
}

/** The flat values of the `settings` section, which titan-api keeps for TitanAPI_GetSetting. */
async function settingsOf(
	sim: Sim,
	steamId: string
): Promise<Record<string, unknown>> {
	const { body } = await sim.snapshot(steamId, { sections: ["settings"] });
	const flat = body?.flat as
		| Record<string, Record<string, unknown>>
		| undefined;
	return flat?.settings ?? {};
}

beforeAll(async () => {
	await startLive();
	watcher = await startRevWatcher();
	await watcher?.ready();
	const deadline = Date.now() + 10_000;
	while (liveFeedState() !== "live" && Date.now() < deadline) {
		// biome-ignore lint/performance/noAwaitInLoops: wait for the change stream
		await sleep(50);
	}
	expect(liveFeedState()).toBe("live");
}, 120_000);

afterEach(() => {
	expect(openLongPolls()).toBe(0);
	expect(wakeListenerCount()).toBe(0);
});

afterAll(async () => {
	await watcher?.close();
	await stopLive();
});

describe("a setting changed while the player is on a server (#668)", () => {
	test("the website's change answers the server's held call and is in the next read", async () => {
		const { sessionId, sim, site, steamId } = await playing();
		expect(await settingsOf(sim, steamId)).toMatchObject({
			"settings.engineerPads": "0",
			"settings.trailGun": "1",
		});
		// The changes of the join itself come first.
		await sleep(1000);
		const newer = newerRev(sim, steamId, await settingsRev(sim, steamId));
		const held = sleep(300).then(() => "held");
		expect(await Promise.race([newer, held])).toBe("held");
		await site({ engineerPads: true, trailGun: false });
		expect(await newer).not.toBeNull();
		expect(await settingsOf(sim, steamId)).toMatchObject({
			"settings.engineerPads": "1",
			"settings.trailGun": "0",
		});
		// Still the connection from before the change.
		expect(sim.sessionOf(steamId)).toBe(sessionId);
	}, 30_000);

	test("a pick on the server is on the website", async () => {
		const { sim, site, steamId } = await playing();
		expect((await site()).values).toMatchObject({
			engineerPads: false,
			trailGun: true,
		});
		sim.emit("player.settings.set", steamId, {
			patch: { engineerPads: 1, trailGun: 0 },
		});
		await sim.flush();
		const { saved, values } = await site();
		expect(values).toMatchObject({ engineerPads: true, trailGun: false });
		expect(saved).toContain("engineerPads");
		expect(saved).toContain("trailGun");
	});

	test("the weapon slots with your own TF2 weapon follow the player to another server", async () => {
		const { sim, steamId } = await playing();
		// Always sent: the plugin saves only a key that the API knows.
		expect(await settingsOf(sim, steamId)).toMatchObject({
			"settings.ownWeapons": "0",
		});
		sim.emit("player.settings.set", steamId, {
			patch: { ownWeapons: EVERY_SLOT },
		});
		sim.disconnect(steamId);
		await sim.flush();
		const other = await createSimServer(app);
		other.connect(steamId, "Alice");
		await other.flush();
		expect(await settingsOf(other, steamId)).toMatchObject({
			"settings.ownWeapons": String(EVERY_SLOT),
		});
	});

	test("a number with a bit that is no weapon slot is refused", () => {
		const accepts = (ownWeapons: number) =>
			GameSettingsPatchSchema.safeParse({ ownWeapons }).success;
		expect(accepts(EVERY_SLOT)).toBe(true);
		expect(accepts(EVERY_SLOT + 1)).toBe(false);
		expect(accepts(-1)).toBe(false);
	});

	test("a removed setting from an older plugin does not stop the others (#3311)", () => {
		expect(
			GameSettingsPatchSchema.parse({ helpMenu: 0, logo: 0, volume: 40 })
		).toEqual({ logo: false, volume: 40 });
		expect(GameSettingsPatchSchema.safeParse({}).success).toBe(false);
		expect(
			GameSettingsPatchSchema.safeParse({ noSuchSetting: 1, volume: 40 })
				.success
		).toBe(false);
	});
});
