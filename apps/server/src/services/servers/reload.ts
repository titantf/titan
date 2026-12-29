// Reload a plugin, the phrases or a config on running game servers from the
// admin panel (titantf/titan#1076). Each server that is online gets the
// commands through the RCON queue, which it polls; an offline one gets
// nothing, or it would run them long after staff asked. A plugin that restarts
// ends an MvM run, so a server with one gets nothing either until staff say so
// (titantf/titan#4749).
import {
	type ReloadParts,
	reloadCommands,
	type ServerReloadSent,
	type ServerReloadStatus,
} from "@hype/contracts/staff-server-reload";
import { GameServerModel, mongoose, RconCommandModel } from "@hype/db";

import { notFound } from "../../lib/errors";
import type { StaffActor } from "../admin/logs";
import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "./format";
import { getLivePings } from "./live";
import { liveHostnames } from "./live-names";

/** Queue a reload on the servers that are online. */
export async function sendReload(
	{
		duringRun = false,
		serverIds,
		...parts
	}: ReloadParts & { duringRun?: boolean; serverIds: readonly string[] },
	staff: StaffActor
): Promise<ServerReloadSent> {
	const wanted = [...new Set(serverIds)];
	const rows = await GameServerModel.find({ _id: { $in: wanted } })
		.select(STAFF_PLACE_FIELDS)
		.lean();
	if (rows.length !== wanted.length) {
		throw notFound("Server not found");
	}
	const [names, pings] = await Promise.all([
		liveHostnames(),
		getLivePings(
			Date.now(),
			rows.map((row) => row._id)
		),
	]);
	const online = new Set(pings.map((ping) => String(ping.serverId)));
	const held = new Set(
		duringRun || parts.plugin.trim() === ""
			? []
			: pings
					.filter((ping) => ping.totalWaves > 0 && ping.players > 0)
					.map((ping) => String(ping.serverId))
	);
	const commands = reloadCommands(parts);
	const createdAt = new Date();
	// A server takes its commands by date, then id: made here, in order.
	const docs = rows
		.filter((row) => online.has(String(row._id)) && !held.has(String(row._id)))
		.flatMap((row) =>
			commands.map((command) => ({
				_id: new mongoose.Types.ObjectId(),
				command,
				createdAt,
				issuerSteamId: staff.steamId ?? undefined,
				issuerUserId: new mongoose.Types.ObjectId(String(staff.id)),
				serverId: row._id,
			}))
		);
	if (docs.length > 0) {
		await RconCommandModel.insertMany(docs);
	}
	return {
		commands,
		servers: rows
			.map((row) => {
				const id = String(row._id);
				return {
					...staffPlace(row, names.get(id)),
					commandIds: docs
						.filter((doc) => String(doc.serverId) === id)
						.map((doc) => String(doc._id)),
					held: held.has(id),
					id,
				};
			})
			.sort(byPlace),
	};
}

/** How far these commands are; only the ones this staff member sent. */
export async function reloadStatus(
	ids: readonly string[],
	staff: StaffActor
): Promise<ServerReloadStatus> {
	const rows = await RconCommandModel.find({
		_id: { $in: [...ids] },
		issuerUserId: staff.id,
	})
		.select("issued response")
		.lean();
	return {
		items: rows.map((row) => ({
			answer: row.response ?? null,
			id: String(row._id),
			taken: Boolean(row.issued),
		})),
	};
}
