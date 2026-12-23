// save_server_stat.php: snapshot live player/bot counts per game server (from
// the live documents: A2S poller + plugin events) plus a network-wide "all"
// row into the servers package's `server_stats` collection.
import {
	GameServerModel,
	type mongoose,
	SERVER_STAT_ALL,
	ServerStatModel,
} from "@hype/db";

import { liveRows } from "../servers/live-state/read";
import { cleanHostname } from "./formulas";
import { rawSampleCutoff } from "./samples";

/** Snapshot slot size: rows are keyed by (ip, slot) so a re-run overwrites instead of duplicating. */
export const SERVER_STAT_SLOT_MS = 5 * 60_000;

const slotOf = (at: Date) =>
	new Date(
		Math.floor(at.getTime() / SERVER_STAT_SLOT_MS) * SERVER_STAT_SLOT_MS
	);

export interface LiveServer {
	bots: number;
	countryId: string;
	hostname: string;
	ip: string;
	map: string;
	/** People only, as in the live document. */
	players: number;
	serverId: string;
}

export interface ServerStatResult {
	bots: number;
	players: number;
	servers: number;
	slot: Date;
}

/**
 * The `players` of a sample row counts everyone, bots included, as the legacy
 * rows do: every reader takes `bots` off it. The live document and the
 * plugin's snapshot count people only.
 */
const everyone = (count: { bots: number; players: number }): number =>
	count.players + count.bots;

/** Every registered game server that is up, from its live document. */
export async function liveServers(now = new Date()): Promise<LiveServer[]> {
	const rows = await liveRows(now);
	if (rows.length === 0) {
		return [];
	}
	const nodes = await GameServerModel.find({
		_id: { $in: rows.map((r) => r.serverId) },
	})
		.select({ address: 1, countryId: 1 })
		.lean();
	const byId = new Map(nodes.map((n) => [String(n._id), n]));
	const out: LiveServer[] = [];
	for (const r of rows) {
		const node = byId.get(String(r.serverId));
		if (!node) {
			continue;
		}
		out.push({
			bots: r.bots,
			countryId: node.countryId ?? "",
			hostname: r.hostname,
			ip: node.address,
			map: r.map,
			players: r.players,
			serverId: String(node._id),
		});
	}
	return out.sort(
		(a, b) => b.players - a.players || a.hostname.localeCompare(b.hostname)
	);
}

/** Upsert one server_stats row per live server + the aggregate "all" row for the current slot. */
export async function saveServerStats(
	now = new Date()
): Promise<ServerStatResult> {
	const slot = slotOf(now);
	const servers = await liveServers(now);
	const row = (
		ip: string,
		set: { bots: number; map: string; name: string; players: number },
		serverId?: string
	) => ({
		updateOne: {
			filter: { date: slot, ip },
			update: {
				$set: {
					...set,
					players: everyone(set),
					...(serverId ? { serverId } : {}),
				},
			},
			upsert: true,
		},
	});
	let players = 0;
	let bots = 0;
	const ops = servers.map((s) => {
		players += s.players;
		bots += s.bots;
		return row(
			s.ip,
			{
				bots: s.bots,
				map: s.map,
				name: `${s.countryId} - ${cleanHostname(s.hostname)}`,
				players: s.players,
			},
			s.serverId
		);
	});
	ops.push(
		row(SERVER_STAT_ALL, { bots, map: "-", name: SERVER_STAT_ALL, players })
	);
	await ServerStatModel.bulkWrite(ops, { ordered: false });
	return { bots, players, servers: servers.length, slot };
}

/**
 * A replayed outage snapshot (`server.heartbeat` received > 180 s late)
 * raises the sample of its own slot: presence corroboration judges the
 * backlog's `session.start`s by the count of their time, and the chart gets
 * the outage. Never lowers a sample, never touches the network-wide row.
 * Samples older than the raw keep period are dropped: their hour is already
 * rolled up and its raw rows deleted (./sample-rollup.ts).
 */
export async function raiseServerStatSample(
	serverId: mongoose.Types.ObjectId,
	sample: { bots: number; hostname: string; map: string; players: number },
	at: Date,
	now = new Date()
): Promise<void> {
	if (at.getTime() < rawSampleCutoff(now).getTime()) {
		return;
	}
	const node = await GameServerModel.findById(serverId)
		.select({ address: 1, countryId: 1 })
		.lean();
	if (!node) {
		return;
	}
	await ServerStatModel.updateOne(
		{ date: slotOf(at), ip: node.address },
		{
			$max: { bots: sample.bots, players: everyone(sample) },
			$setOnInsert: {
				map: sample.map,
				name: `${node.countryId ?? ""} - ${cleanHostname(sample.hostname)}`,
				serverId,
			},
		},
		{ upsert: true }
	);
}
