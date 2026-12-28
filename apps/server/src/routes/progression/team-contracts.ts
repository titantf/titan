// Work package: progression — team contracts running on the game servers
// (titantf/titan#1251). Public: the Team tab of the Contracts page shows them
// so a player can join the server and help. The game reports each run through
// `teamcontracts.start` / `teamcontracts.complete`, a server on the old plugin
// through `sidequests.start` / `sidequests.complete` (services/game/quests-law).
import {
	type RunningTeamContract,
	type RunningTeamContracts,
	runningTeamContractsSchema,
} from "@hype/contracts/team-contracts";
import { GameServerModel, GameSideQuestRunModel } from "@hype/db";
import { teamContractReward } from "@hype/game-contract";
import { Hono } from "hono";

import { type AppEnv, cacheFor } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import type { ObjectId } from "../../services/game/core/types";
import { connectTarget, staffPlace } from "../../services/servers/format";
import { liveHostnames } from "../../services/servers/live-names";

const TAGS = ["progression"];
/** One contract per server at a time; this caps a broken feed. */
const MAX_RUNNING = 50;

interface RunRow {
	endsAt: Date;
	goal?: string | null;
	kind: RunningTeamContract["kind"];
	serverId: ObjectId;
	startedAt: Date;
	team: RunningTeamContract["team"];
}

interface ServerRow {
	_id: unknown;
	address: string;
	alias?: string | null;
	enabled?: boolean;
	region?: string | null;
}

/**
 * Without the runs that a later one of the same server replaced: a server runs
 * one contract at a time, so an older run without an end was cut off by a crash
 * (#3336). Its row stays open, because a late end of it can still pay.
 */
async function newestOfEachServer(runs: RunRow[]): Promise<RunRow[]> {
	const oldest = Math.min(...runs.map((run) => run.startedAt.getTime()));
	const ended = await GameSideQuestRunModel.find(
		{
			completedAt: { $gt: new Date(oldest) },
			serverId: { $in: runs.map((run) => run.serverId) },
		},
		{ serverId: 1, startedAt: 1 }
	).lean<Pick<RunRow, "serverId" | "startedAt">[]>();
	const newest = new Map<string, number>();
	for (const run of [...runs, ...ended]) {
		const id = String(run.serverId);
		newest.set(id, Math.max(newest.get(id) ?? 0, run.startedAt.getTime()));
	}
	return runs.filter(
		(run) => run.startedAt.getTime() === newest.get(String(run.serverId))
	);
}

/** Team contracts not ended yet, soonest to end first, on listed servers. */
export async function runningTeamContracts(
	now: Date
): Promise<RunningTeamContracts> {
	const open = await GameSideQuestRunModel.find(
		{ completedAt: null, endsAt: { $gt: now } },
		{ endsAt: 1, goal: 1, kind: 1, serverId: 1, startedAt: 1, team: 1 }
	)
		.sort({ endsAt: 1 })
		.limit(MAX_RUNNING)
		.lean<RunRow[]>();
	if (open.length === 0) {
		return { contracts: [], now: now.toISOString() };
	}
	const runs = await newestOfEachServer(open);
	const [servers, hostnames] = await Promise.all([
		GameServerModel.find(
			{ _id: { $in: runs.map((r) => r.serverId) } },
			{ address: 1, alias: 1, enabled: 1, region: 1 }
		).lean<ServerRow[]>(),
		liveHostnames(),
	]);
	const byId = new Map(servers.map((s) => [String(s._id), s]));
	const contracts: RunningTeamContract[] = [];
	for (const run of runs) {
		const server = byId.get(String(run.serverId));
		if (!server || server.enabled === false) {
			continue;
		}
		const place = staffPlace(server, hostnames.get(String(server._id)));
		contracts.push({
			connect: connectTarget(server),
			endsAt: run.endsAt.toISOString(),
			goal: run.goal ?? "",
			kind: run.kind,
			reward: teamContractReward(run.kind),
			server: place.name,
			startedAt: run.startedAt.toISOString(),
			team: run.team,
		});
	}
	return { contracts, now: now.toISOString() };
}

export const teamContractsRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		response: runningTeamContractsSchema,
		summary: "Team contracts running on the game servers right now",
		tags: TAGS,
	}),
	async (c) => {
		const body = await runningTeamContracts(new Date());
		cacheFor(c, 15, { staleWhileRevalidate: 30 });
		return c.json(body);
	}
);
