// The A2S poller (job `server-status-poll`, every 15 s, one API process via
// the job lock): queries every enabled game server at once with a short
// timeout and applies each answer or miss to its live document. A2S_PLAYER
// is only asked when the plugin has not reported the player list recently.
import type { mongoose } from "@hype/db";
import { GameServerModel } from "@hype/db";
import type { A2SStatus } from "../a2s";
import { queryStatus } from "../a2s";
import { applyA2sAnswer, applyA2sMiss } from "./reduce-a2s";
import { pluginListFresh } from "./state";
import { loadLive, updateLive } from "./store";

export type StatusQuery = typeof queryStatus;

export interface PollResult {
	/** Servers whose visible state changed (revision bumped). */
	changed: number;
	/** Servers whose live document could not be written (logged by the job). */
	failed: number;
	offline: number;
	online: number;
	polled: number;
}

interface Target {
	_id: mongoose.Types.ObjectId;
	address: string;
}

/** Every enabled server, polled in parallel. */
export async function pollServers(
	options: { now?: () => Date; query?: StatusQuery; signal?: AbortSignal } = {}
): Promise<PollResult> {
	const clock = options.now ?? (() => new Date());
	const query = options.query ?? queryStatus;
	const servers = await GameServerModel.find({ enabled: true })
		.select("address")
		.lean<Target[]>();
	const live = await loadLive(servers.map((s) => s._id));
	const started = clock();
	const results = await Promise.all(
		servers.map(async (server) => {
			const doc = live.get(String(server._id));
			const wantPlayers = !(doc && pluginListFresh(doc, started));
			const status: A2SStatus = await query(server.address, {
				players: wantPlayers,
			});
			if (options.signal?.aborted) {
				return null;
			}
			const now = clock();
			try {
				const { doc: next, visible } = await updateLive(
					server._id,
					(d) =>
						status.ok
							? applyA2sAnswer(d, status, now)
							: applyA2sMiss(d, status.error, now),
					now
				);
				return { failed: false, online: next.online, visible };
			} catch {
				return { failed: true, online: false, visible: false };
			}
		})
	);
	const done = results.filter((r) => r !== null && !r.failed) as {
		online: boolean;
		visible: boolean;
	}[];
	return {
		changed: done.filter((r) => r.visible).length,
		failed: results.filter((r) => r?.failed).length,
		offline: done.filter((r) => !r.online).length,
		online: done.filter((r) => r.online).length,
		polled: done.length,
	};
}
