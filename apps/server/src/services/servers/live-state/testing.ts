// Test helpers of the live server state (test-only; never imported by the app).
import type { mongoose } from "@hype/db";
import type { A2SInfo } from "../a2s";
import type { HeartbeatInput } from "../game";
import { recordHeartbeat } from "../game";

/** A full heartbeat with neutral defaults. */
export const heartbeatInput = (
	overrides: Partial<HeartbeatInput> = {}
): HeartbeatInput => ({
	bots: 0,
	connecting: 0,
	currentWave: 0,
	gameVersion: "",
	hostname: "",
	locked: false,
	map: "",
	mission: "",
	playerList: [],
	players: 0,
	pluginVersion: "",
	slots: 0,
	smVersion: "",
	status: "",
	totalWaves: 0,
	...overrides,
});

/**
 * Give a server live state as a plugin snapshot taken at `at` would (the
 * public write path; replaces seeding heartbeat_pings rows in old tests).
 */
export function seedLive(
	serverId: mongoose.Types.ObjectId,
	overrides: Partial<HeartbeatInput> = {},
	at = new Date()
) {
	return recordHeartbeat(serverId, heartbeatInput(overrides), at);
}

/** An A2S_INFO answer with neutral defaults. */
export const a2sInfo = (overrides: Partial<A2SInfo> = {}): A2SInfo => ({
	bots: 0,
	folder: "tf",
	game: "Team Fortress",
	locked: false,
	map: "pl_upward",
	maxPlayers: 24,
	name: "Test server",
	players: 0,
	version: "9876543",
	...overrides,
});
