// One message from staff to many game servers at once (titantf/titan#2906).
// It goes through the same queue as every console command, once per server,
// and is thrown away when a server does not take it within minutes: an old
// message never shows up later. A server that is off is named, not skipped.
import {
	cleanServerMessage,
	SERVER_MESSAGE_MAX_AGE_MS,
	SERVER_MESSAGE_SHOW_LABELS,
	SERVER_MESSAGES_SHOWN,
	type ServerMessage,
	type ServerMessageShow,
	type ServerMessageState,
	serverMessageProblem,
} from "@hype/contracts/server-messages";
import {
	GameServerModel,
	mongoose,
	RconCommandModel,
	ServerMessageModel,
} from "@hype/db";

import { AdminError } from "../../admin/errors";
import { logStaffAction, type StaffActor } from "../../admin/logs";
import {
	assertServersWithinScope,
	staffServerScope,
} from "../../admin/server-scope";
import { queueRconCommand, STAFF_MESSAGE_JOB } from "../game";
import { getLivePings, serverLabel } from "../live";
import { addConsoleLines } from "./store";

/** SourceMod's own commands: they reach every player on the server. */
const COMMAND: Record<ServerMessageShow, string> = {
	center: "sm_csay",
	chat: "sm_say",
	menu: "sm_msay",
};

/** The servers the message is for: the picked ones, or all the actor may reach. */
async function targetsOf(actor: StaffActor, servers: "all" | string[]) {
	if (servers !== "all") {
		await assertServersWithinScope(actor, servers);
	}
	const scope = await staffServerScope(actor);
	const nodes = await GameServerModel.find(
		servers === "all" ? {} : { _id: { $in: servers } }
	)
		.select("legacyId tags")
		.lean();
	return nodes.filter(scope.covers);
}

export async function sendServerMessage(
	actor: StaffActor,
	input: { servers: "all" | string[]; show: ServerMessageShow; text: string }
): Promise<{ id: string }> {
	const problem = serverMessageProblem(input.text);
	if (problem) {
		throw new AdminError(400, "MESSAGE_REFUSED", problem);
	}
	const nodes = await targetsOf(actor, input.servers);
	const pings = await getLivePings(
		Date.now(),
		nodes.map((node) => node._id)
	);
	const live = new Set(pings.map((ping) => String(ping.serverId)));
	const online = nodes
		.filter((node) => live.has(String(node._id)))
		.map((node) => ({ commandId: new mongoose.Types.ObjectId(), node }));
	if (online.length === 0) {
		throw new AdminError(
			409,
			"NO_SERVER_ONLINE",
			"None of these servers is online, so nothing was sent."
		);
	}
	const text = cleanServerMessage(input.text);
	const command = `${COMMAND[input.show]} ${text}`;
	const commandIds = new Map(
		online.map(({ commandId, node }) => [String(node._id), commandId])
	);
	// The row first: a server whose command could not be queued still shows.
	const message = await ServerMessageModel.create({
		by: actor.name,
		servers: nodes.map((node) => ({
			commandId: commandIds.get(String(node._id)) ?? null,
			serverId: node._id,
		})),
		show: input.show,
		text,
		userId: actor.id,
	});
	const labels = online.map(({ node }) => `#${serverLabel(node)}`).join(", ");
	await logStaffAction(
		actor,
		`sent "${text}" (${SERVER_MESSAGE_SHOW_LABELS[input.show]}) to ${online.length} of ${nodes.length} servers: ${labels}`,
		{ hostname: "RCON" }
	);
	await Promise.all(
		online.map(async ({ commandId, node }) => {
			await queueRconCommand({
				command,
				id: commandId,
				issuerJob: STAFF_MESSAGE_JOB,
				issuerSteamId: actor.steamId,
				issuerUserId: actor.id,
				serverId: node._id,
			});
			await addConsoleLines(node._id, [
				{ by: actor.name, text: `> ${command}` },
			]);
		})
	);
	return { id: String(message._id) };
}

function stateOf(
	commandId: unknown,
	issued: ReadonlySet<string>,
	fresh: boolean
): ServerMessageState {
	if (!commandId) {
		return "offline";
	}
	if (issued.has(String(commandId))) {
		return "got";
	}
	return fresh ? "waiting" : "missed";
}

/** The last messages, with the servers this staff member may see. */
export async function recentServerMessages(
	actor: StaffActor,
	now = Date.now()
): Promise<ServerMessage[]> {
	const [scope, rows] = await Promise.all([
		staffServerScope(actor),
		ServerMessageModel.find({})
			.sort({ at: -1 })
			.limit(SERVER_MESSAGES_SHOWN)
			.lean(),
	]);
	const targets = rows.flatMap((row) => row.servers);
	const [nodes, commands] = await Promise.all([
		GameServerModel.find({ _id: { $in: targets.map((t) => t.serverId) } })
			.select("tags")
			.lean(),
		RconCommandModel.find({
			_id: { $in: targets.flatMap((t) => t.commandId ?? []) },
			issued: true,
		})
			.select("_id")
			.lean(),
	]);
	const seen = new Set(
		nodes.filter(scope.covers).map((node) => String(node._id))
	);
	const issued = new Set(commands.map((command) => String(command._id)));
	return rows
		.map((row): ServerMessage => {
			const fresh = now - row.at.getTime() < SERVER_MESSAGE_MAX_AGE_MS;
			return {
				at: row.at.toISOString(),
				by: row.by,
				id: String(row._id),
				servers: row.servers
					.filter((t) => seen.has(String(t.serverId)))
					.map((t) => ({
						id: String(t.serverId),
						state: stateOf(t.commandId, issued, fresh),
					})),
				show: row.show,
				text: row.text,
			};
		})
		.filter((message) => message.servers.length > 0);
}
