// Tells players of the server queue (#510) that a server has a place for them.
// The open page shows it by itself: this is for who plays on another server of
// ours, and for a party's members with no page open, whose place would lapse.
import { PartyModel } from "@hype/db";

import { logEvent } from "../../../lib/request-log";
import { notify } from "../../core/notifications";
import { CHALLENGE_NOTICE_TYPE } from "../challenge-now/party";
import { tellReady } from "../party/ready-notice";
import { isAway, type PartyRow } from "../party/rules";
import { loadPlaying } from "../party/store";
import type { QueueRow, QueueServer } from "./rules";

type Servers = ReadonlyMap<string, QueueServer>;
type Rows = readonly (QueueRow & { title: string })[];

interface Made {
	serverId: string;
	steamIds: readonly string[];
}

/** The website, the bell and push, for the members who are away. */
async function tellAway(
	servers: Servers,
	rows: Rows,
	made: readonly Made[],
	now: Date
): Promise<void> {
	const goesTo = new Map(
		made.flatMap(({ serverId, steamIds }) =>
			steamIds.map((steamId) => [steamId, servers.get(serverId)] as const)
		)
	);
	const theirs = new Map(
		rows
			.filter((row) => row.partyId && goesTo.has(row.steamId))
			.map((row) => [row.steamId, row] as const)
	);
	if (theirs.size === 0) {
		return;
	}
	const ids = new Set([...theirs.values()].flatMap((row) => row.partyId ?? []));
	const [parties, playing] = await Promise.all([
		PartyModel.find({ _id: { $in: [...ids] } }).lean<PartyRow[]>(),
		loadPlaying(now),
	]);
	await Promise.all(
		parties.flatMap(({ leaderId, members }) =>
			members.map(async (member) => {
				const row = theirs.get(member.steamId);
				const server = goesTo.get(member.steamId);
				if (row && server && isAway(member, playing, now)) {
					await notify({
						category: "activity",
						href: `/servers/${server.id}`,
						message: `${row.title} is on at ${server.name}. Join your party there.`,
						recipientId: member.userId,
						senderId: leaderId,
						title: "Your party's server is ready",
						type: CHALLENGE_NOTICE_TYPE,
					});
				}
			})
		)
	);
}

/** Everybody of `made` hears of their place, wherever they are. */
export async function tellMatched(
	servers: Servers,
	rows: Rows,
	made: readonly Made[],
	until: Date,
	now: Date
): Promise<void> {
	const titles = new Map(rows.map(({ steamId, title }) => [steamId, title]));
	await Promise.all(
		made.map(async ({ serverId, steamIds }) => {
			const server = servers.get(serverId);
			if (server) {
				const going = steamIds.map((steamId) => ({
					steamId,
					title: titles.get(steamId) ?? "",
				}));
				await tellReady(server, going, until, now);
			}
		})
	);
	// Not told is no reason to stop: the place is theirs anyway.
	await tellAway(servers, rows, made, now).catch((error: unknown) =>
		logEvent("warn", { action: "servers.queue.notice_failed" }, error)
	);
}
