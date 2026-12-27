// Shared helpers of the server-admin test suites (test-only; never imported by the app).
import { type mongoose, UserModel } from "@hype/db";
import type { EventResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import {
	createSimServer,
	type FlushResult,
	type OutboxRow,
	type SimServer,
} from "../testing/sim";

/** Non-`Game*` models whose unique indexes these suites rely on. */
export const SERVER_ADMIN_MODELS = [
	"AnticheatDetection",
	"Ban",
	"GameContentFile",
	"GameWelcome",
	"HeartbeatSeed",
	"IpBan",
	"RconCommand",
	"RoleGrant",
	"ServerCommand",
	"ServerLog",
	"ShadowBan",
	"StartupOrder",
	"Strike",
] as const;

export const ADMIN = "76561198000000201";
export const MOD = "76561198000000202";
export const PLAYER = "76561198000000203";
export const OTHER = "76561198000000204";

export async function setupServerAdmin(): Promise<App> {
	return await setupGameTests(SERVER_ADMIN_MODELS);
}

export async function resetServerAdmin(): Promise<void> {
	await clearGameDb();
}

/** Result of `row` in a flush (throws when missing, to keep assertions short). */
export function resultOf(
	sim: SimServer,
	flush: FlushResult,
	row: OutboxRow
): EventResult {
	const r = flush.results.get(sim.eventId(row.seq));
	if (!r) {
		throw new Error(`no result for ${row.type} #${row.seq}`);
	}
	return r;
}

/** All results of `row` across every response of a flush (duplicates, concurrency). */
export function allResultsOf(
	sim: SimServer,
	flush: FlushResult,
	row: OutboxRow
): EventResult[] {
	const id = sim.eventId(row.seq);
	return flush.responses.flatMap(
		(r) => r.body?.results.filter((x) => x.id === id) ?? []
	);
}

export async function setSiteRole(steamId: string, role: string) {
	await UserModel.updateOne({ steamId }, { $set: { role } });
}

export async function userIdOf(
	steamId: string
): Promise<mongoose.Types.ObjectId> {
	const user = await UserModel.findOne({ steamId }).select({ _id: 1 }).lean();
	if (!user?._id) {
		throw new Error(`no user for ${steamId}`);
	}
	return user._id as mongoose.Types.ObjectId;
}

export async function getJson<T>(
	sim: SimServer,
	path: string
): Promise<{ body: T; status: number }> {
	const res = await sim.request("GET", path);
	const text = await res.text();
	return { body: (text ? JSON.parse(text) : null) as T, status: res.status };
}

/** A section body out of a `sim.snapshot()` response (empty object when missing). */
export function sectionOf<T = Record<string, unknown>>(
	snap: { body: Record<string, unknown> | null },
	name: string
): T {
	const sections = (snap.body?.sections ?? {}) as Record<string, unknown>;
	return (sections[name] ?? {}) as T;
}

/** Corroborate up to `players` open sessions (§5.4) with a heartbeat. */
export async function heartbeat(
	sim: SimServer,
	players: number
): Promise<void> {
	sim.emit("server.heartbeat", null, { map: sim.map, players });
	await sim.flush();
}

/** A server with a mod and a player connected (users ensured). */
export async function staffed(
	app: App,
	name = "Titan.TF | Upward"
): Promise<SimServer> {
	const sim = await createSimServer(app, { name });
	// Staff actions need an established actor session (>= 2 min).
	sim.connect(MOD, "Mod", sim.now() - 150);
	await heartbeat(sim, 4);
	sim.connect(PLAYER, "Victim");
	await sim.flush();
	await setSiteRole(MOD, "mod");
	return sim;
}

/** An `admin.ban` payload by the mod against `target`. */
export const banPayload = (target = PLAYER, minutes = 60, extra = {}) => ({
	minutes,
	name: "Mod",
	reason: "Cheating",
	targetName: "Victim",
	targetSteamId: target,
	...extra,
});
