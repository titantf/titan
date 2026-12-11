#!/usr/bin/env bun
// Database side of the local live tests (scripts/game/live, docs/game/LIVE-TESTS.md).
//
//   bun scripts/game-live.ts prepare   drop the test database, ensure indexes,
//                                      register one `dev` GameServer; prints
//                                      {"serverId","token"} as JSON
//   bun scripts/game-live.ts inspect <serverId>
//                                      prints what the plugins left in the
//                                      database: the server row, its
//                                      GameEvents by type and status, and its
//                                      heartbeat pings (count and latest)
//
// LIVE_DATABASE_URL names the database; it must contain "test".
import {
	createDb,
	GameEventModel,
	GameServerModel,
	HeartbeatPingModel,
	mongoose,
} from "@hype/db";

import { rotateServerToken } from "../src/services/servers/game";

const DB_URL =
	process.env.LIVE_DATABASE_URL ??
	"mongodb://127.0.0.1:27017/hype_test_game_live?replicaSet=rs0";

if (!/test/iu.test(new URL(DB_URL).pathname)) {
	throw new Error("LIVE_DATABASE_URL must name a *test* database");
}

async function prepare(port: string) {
	await mongoose.connection.db?.dropDatabase();
	await mongoose.syncIndexes();
	const server = await GameServerModel.create({
		address: `127.0.0.1:${port}`,
		alias: "Live test",
		enabled: true,
		trust: "dev",
	});
	const token = await rotateServerToken(server._id);
	if (!token) {
		throw new Error("token rotation failed");
	}
	return { serverId: String(server._id), token };
}

async function inspect(serverId: string) {
	const id = new mongoose.Types.ObjectId(serverId);
	const server = await GameServerModel.findById(id).lean();
	const pings = await HeartbeatPingModel.countDocuments({ serverId: id });
	const latest = await HeartbeatPingModel.findOne({ serverId: id })
		.sort({ time: -1 })
		.select({ _id: 0, map: 1, pluginVersion: 1, smVersion: 1, time: 1 })
		.lean();
	const events = await GameEventModel.aggregate<{
		_id: { status: string; type: string };
		n: number;
	}>([
		{ $match: { serverId: id } },
		{ $group: { _id: { status: "$status", type: "$type" }, n: { $sum: 1 } } },
	]);
	return {
		events: events.map((e) => ({
			n: e.n,
			status: e._id.status,
			type: e._id.type,
		})),
		heartbeats: { count: pings, latest },
		server,
	};
}

async function main() {
	const [command, value = ""] = process.argv.slice(2);
	await createDb({ DATABASE_URL: DB_URL, NODE_ENV: "development" });
	try {
		let out: unknown;
		if (command === "prepare") {
			out = await prepare(value || "27400");
		} else if (command === "inspect") {
			out = await inspect(value);
		} else {
			throw new Error(
				"usage: game-live.ts prepare [port] | inspect <serverId>"
			);
		}
		process.stdout.write(`${JSON.stringify(out)}\n`);
	} finally {
		await mongoose.disconnect();
	}
}

await main();
