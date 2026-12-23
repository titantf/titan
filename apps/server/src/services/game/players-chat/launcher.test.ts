// GET /players/:id/launcher (#45): a live launcher sign-in is a yes, a browser,
// an expired or a staff session is a no, and only the player's server may ask.
// With a launcher it names the outdated content packs of its last report (#1442).
import { beforeAll, beforeEach, expect, test } from "bun:test";

import {
	ContentPackModel,
	LauncherPacksModel,
	SessionModel,
	UserModel,
} from "@hype/db";
import type { PlayerLauncherResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer } from "../testing/sim";
import { A, B, getJson, resetPlayersChat, setupPlayersChat } from "./testing";

const DAY_MS = 86_400_000;

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
});

async function signIn(
	token: string,
	userAgent: string,
	extra: { expiresAt?: Date; impersonatedBy?: string } = {}
): Promise<void> {
	await UserModel.updateOne(
		{ steamId: A },
		{ $setOnInsert: { email: `${A}@example.test`, name: "Alpha" } },
		{ upsert: true }
	);
	const user = await UserModel.findOne({ steamId: A }).lean();
	if (!user?._id) {
		throw new Error("the test user is missing");
	}
	await SessionModel.create({
		expiresAt: new Date(Date.now() + DAY_MS),
		token,
		userAgent,
		userId: user._id,
		...extra,
	});
}

test("only a live launcher sign-in counts as having the launcher", async () => {
	const sim = await createSimServer(app);
	sim.connect(A, "Alpha");
	await sim.heartbeat();
	await sim.flush();
	const read = async () => {
		const res = await getJson<PlayerLauncherResponse>(
			sim,
			`/players/${A}/launcher`
		);
		expect(res.status).toBe(200);
		return res.body.launcher;
	};

	expect(await read()).toBe(false);
	await signIn("browser", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
	await signIn("expired", "TitanDesktop/1.0.0", {
		expiresAt: new Date(Date.now() - DAY_MS),
	});
	await signIn("staff", "TitanDesktop/1.0.0", { impersonatedBy: "staff" });
	expect(await read()).toBe(false);
	await signIn("launcher", "TitanDesktop/1.0.0");
	expect(await read()).toBe(true);
});

test("names the packs of the last report that titan.tf has a newer version of", async () => {
	const sim = await createSimServer(app);
	sim.connect(A, "Alpha");
	await sim.heartbeat();
	await sim.flush();
	await signIn("browser", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
	const user = await UserModel.findOne({ steamId: A }).lean();
	if (!user) {
		throw new Error("the test user is missing");
	}
	const read = async () => {
		const res = await getJson<PlayerLauncherResponse>(
			sim,
			`/players/${A}/launcher`
		);
		expect(res.status).toBe(200);
		return res.body.outdatedPacks;
	};
	const report = (
		packs: { key: string; version: string }[],
		reportedAt = new Date()
	) =>
		LauncherPacksModel.updateOne(
			{ userId: user._id },
			{ $set: { packs, reportedAt } },
			{ upsert: true }
		);
	const pack = (key: string, name: string, hash: string, sort: number) => ({
		key,
		name,
		sort,
		treeHash: hash.repeat(64),
		version: `2026.12.20-${hash.repeat(8)}`,
	});
	await ContentPackModel.create([
		pack("maps", "Titan Maps", "a", 1),
		pack("sounds", "Titan Sounds", "b", 2),
		{ ...pack("hidden", "Hidden", "c", 3), published: false },
	]);
	const maps = { key: "maps", version: "2026.12.20-aaaaaaaa" };
	const oldMaps = { key: "maps", version: "2026.12.01-00000000" };
	const oldSounds = { key: "sounds", version: "2026.12.01-00000000" };

	// A report without a live launcher sign-in may be out of date itself.
	await report([oldMaps]);
	expect(await read()).toBeNull();
	await signIn("launcher", "TitanDesktop/1.0.0");
	expect(await read()).toEqual(["Titan Maps"]);

	await report([oldSounds, oldMaps]);
	expect(await read()).toEqual(["Titan Maps", "Titan Sounds"]);
	await report([maps]);
	expect(await read()).toEqual([]);
	// The same files under another date are current.
	await report([{ key: "maps", version: "2026.12.02-aaaaaaaa" }]);
	expect(await read()).toEqual([]);
	// Packs titan.tf does not offer can't be updated.
	await report([
		{ key: "hidden", version: "1" },
		{ key: "gone", version: "1" },
	]);
	expect(await read()).toEqual([]);

	// Nothing to compare: no pack turned on, a report from long ago, or none.
	await report([]);
	expect(await read()).toBeNull();
	await report([oldMaps], new Date(Date.now() - 31 * DAY_MS));
	expect(await read()).toBeNull();
	await LauncherPacksModel.deleteMany({});
	expect(await read()).toBeNull();
});

test("a server cannot ask about a player who is not on it", async () => {
	const sim = await createSimServer(app);
	const res = await getJson(sim, `/players/${B}/launcher`);
	expect(res.status).toBe(403);
});
