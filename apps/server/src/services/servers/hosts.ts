// Manage the machines the game servers run on, through the panel that runs
// each one (./hosts/targets): status and resource use, console, power, and
// backups. Files: ./hosts/files. Every change writes a staff log row
// (./hosts/change); a server whose changes are not switched on is read only.
import {
	type HostBackup,
	type HostBackupList,
	type HostBackupStatus,
	type HostChange,
	type HostConsole,
	type HostStatus,
	hostCommandProblem,
	isStoppingAction,
	mayHavePlayers,
	POWER_LABELS,
	POWER_REASON_MIN,
	type PowerAction,
	type PowerState,
	type ServerHost,
	type ServerHostList,
} from "@hype/contracts/staff-server-hosts";
import { GameServerModel, mongoose, TestServerModel } from "@hype/db";
import type { ScopedServer } from "@hype/db/lib/server-scope";

import { badRequest, HttpError, notFound } from "../../lib/errors";
import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "./format";
import { runChange, runLogged } from "./hosts/change";
import { hostCall } from "./hosts/client";
import {
	agentsByServer,
	type Env,
	type HostTarget,
	resolveTarget,
	testTarget,
} from "./hosts/targets";
import { getLivePings } from "./live";
import { liveHostnames } from "./live-names";

/** Writes the staff log row of a change. */
export type LogHost = (action: string) => Promise<unknown>;

export const HOST_NOT_CONNECTED = {
	code: "HOST_NOT_CONNECTED",
	description: "No panel manages this server's machine yet",
	status: 409,
};
export const HOST_READ_ONLY = {
	code: "HOST_READ_ONLY",
	description: "Changes to this server's machine are switched off",
	status: 409,
};
export const PLAYERS_ONLINE = {
	code: "PLAYERS_ONLINE",
	description:
		"Players are on the server, or their number is not known: this needs `force` and a reason",
	status: 409,
};

const env = (): Env => process.env;

interface ServerRow {
	_id: mongoose.Types.ObjectId;
	address: string;
	alchemyId?: string | null;
	alias?: string | null;
	countryId?: string | null;
	flagId?: string | null;
	region?: string | null;
	tags?: string[] | null;
}

const FIELDS = `${STAFF_PLACE_FIELDS} alchemyId tags`;
/** The player count before a stop: the browser waits for all of it together. */
const CHECK_TIMEOUT_MS = 6000;
/** A machine may take this long; the browser does not wait for it. */
const POWER_TIMEOUT_MS = 150_000;
const BACKUP_TIMEOUT_MS = 15 * 60_000;

function toHost(
	server: ServerRow,
	agents = agentsByServer(env()),
	hostname?: string
): ServerHost {
	const { kind, problem, target } = resolveTarget(server, env(), agents);
	return {
		...staffPlace(server, hostname),
		id: String(server._id),
		kind,
		problem,
		writes: target?.writes ?? false,
	};
}

/** Every game server, or only those the staff member's grant covers. */
export async function listHosts(
	covers: (server: ScopedServer) => boolean = () => true
): Promise<ServerHostList> {
	const [servers, names] = await Promise.all([
		GameServerModel.find({}).select(FIELDS).lean<ServerRow[]>(),
		liveHostnames(),
	]);
	const agents = agentsByServer(env());
	return {
		items: servers
			.filter(covers)
			.map((server) => toHost(server, agents, names.get(String(server._id))))
			.sort(byPlace),
	};
}

export interface Managed {
	host: ServerHost;
	serverId: mongoose.Types.ObjectId;
	target: HostTarget;
}

/** A test server (titantf/titan#667): it is not in the registry. */
async function managedTestServer(id: string): Promise<Managed> {
	const target = testTarget(env(), id);
	const row = target
		? await TestServerModel.findOne({ serverId: target.remoteId.toLowerCase() })
				.select("name")
				.lean<{ name: string }>()
		: null;
	if (!(target && row)) {
		throw notFound("Server not found");
	}
	return {
		host: {
			address: "",
			countryId: "",
			flagId: "",
			id,
			kind: target.kind,
			name: row.name,
			problem: null,
			region: "",
			writes: target.writes,
		},
		serverId: new mongoose.Types.ObjectId(id),
		target,
	};
}

/** The server and its panel; 404 / 409 in words when it cannot be managed. */
export async function managed(id: string, write = false): Promise<Managed> {
	const server = await GameServerModel.findById(id)
		.select(FIELDS)
		.lean<ServerRow>();
	if (!server) {
		return managedTestServer(id);
	}
	const { problem, target } = resolveTarget(server, env());
	const host = toHost(server);
	if (!target) {
		throw new HttpError(
			409,
			HOST_NOT_CONNECTED.code,
			problem ?? HOST_NOT_CONNECTED.description
		);
	}
	if (write && !target.writes) {
		throw new HttpError(
			409,
			HOST_READ_ONLY.code,
			"Changes to this server's machine are switched off. It can be read, not changed."
		);
	}
	return { host, serverId: server._id, target };
}

interface PanelStats {
	state: PowerState | null;
	stats: {
		cpuPercent: number;
		diskTotalBytes: number;
		diskUsedBytes: number;
		memoryBytes: number;
		memoryLimitBytes: number;
		players?: { max: number; online: number } | null;
		uptimeSeconds: number;
	} | null;
}

/** Players on now: the panel's count, else the server's last heartbeat. */
async function playersOn(
	serverId: mongoose.Types.ObjectId,
	panel: PanelStats["stats"]
): Promise<number | null> {
	if (typeof panel?.players?.online === "number") {
		return panel.players.online;
	}
	const [live] = await getLivePings(Date.now(), [serverId]);
	// Someone still loading in is on it too.
	return live ? live.players + live.connecting : null;
}

export async function hostStatus(id: string): Promise<HostStatus> {
	const { host, serverId, target } = await managed(id);
	const { state, stats } = await hostCall<PanelStats>(target, "GET", "/stats");
	return {
		host,
		playersOnline: await playersOn(serverId, stats),
		state: state ?? null,
		stats: stats
			? {
					cpuPercent: stats.cpuPercent,
					diskTotalBytes: stats.diskTotalBytes,
					diskUsedBytes: stats.diskUsedBytes,
					memoryBytes: stats.memoryBytes,
					memoryLimitBytes: stats.memoryLimitBytes,
					uptimeSeconds: stats.uptimeSeconds,
				}
			: null,
	};
}

export async function hostConsole(
	id: string,
	lines: number
): Promise<HostConsole> {
	const { target } = await managed(id);
	const answer = await hostCall<{ lines?: unknown }>(
		target,
		"GET",
		"/console",
		{
			query: { lines },
		}
	);
	const all = Array.isArray(answer.lines) ? answer.lines : [];
	return {
		lines: all.filter((line): line is string => typeof line === "string"),
	};
}

export async function sendCommand(
	id: string,
	command: string,
	log: LogHost
): Promise<void> {
	const problem = hostCommandProblem(command);
	if (problem) {
		throw badRequest(problem);
	}
	const { host, target } = await managed(id, true);
	const text = command.trim();
	await runLogged(log, `sent "${text}" to the console of ${host.name}`, () =>
		hostCall(target, "POST", "/command", { json: { command: text } })
	);
}

/** What a member says when players would be thrown off. */
export interface ForceInput {
	force: boolean;
	reason: string;
}

const whyOf = (input: ForceInput): string => {
	const reason = input.reason.trim();
	return reason ? ` (reason: ${reason})` : "";
};

/**
 * Before anything that takes the game down: refused while people play, or
 * while their number is not known, unless forced with a reason.
 */
async function assertNobodyPlays(
	{ host, serverId, target }: Managed,
	input: ForceInput
): Promise<void> {
	const { state, stats } = await hostCall<PanelStats>(target, "GET", "/stats", {
		timeoutMs: CHECK_TIMEOUT_MS,
	});
	const players = await playersOn(serverId, stats);
	const forced = input.force && input.reason.trim().length >= POWER_REASON_MIN;
	if (forced || !mayHavePlayers(players, state ?? null)) {
		return;
	}
	const who =
		players === null
			? `The number of players on ${host.name} is unknown`
			: `${players} ${players === 1 ? "player is" : "players are"} on ${host.name}`;
	throw new HttpError(
		409,
		PLAYERS_ONLINE.code,
		`${who}. Give a reason to do it anyway.`
	);
}

export async function setPower(
	id: string,
	input: ForceInput & { action: PowerAction },
	log: LogHost
): Promise<HostChange> {
	const server = await managed(id, true);
	const { host, target } = server;
	if (isStoppingAction(input.action)) {
		await assertNobodyPlays(server, input);
	}
	return runChange(
		log,
		`${POWER_LABELS[input.action].toLowerCase()}: ${host.name}${whyOf(input)}`,
		() =>
			hostCall(target, "POST", "/power", {
				json: { action: input.action },
				timeoutMs: POWER_TIMEOUT_MS,
			})
	);
}

/* --------------------------------- Backups -------------------------------- */

interface PanelBackup {
	createdAt?: number | string | null;
	id: string;
	name?: string;
	sizeBytes?: number;
	status?: string;
}

const BACKUP_STATUSES = new Set<HostBackupStatus>([
	"creating",
	"failed",
	"fetching",
	"ready",
	"restoring",
	"uploading",
]);

function isoTime(value: number | string | null | undefined): string | null {
	if (value === null || value === undefined || value === "") {
		return null;
	}
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const toBackup = (b: PanelBackup): HostBackup => ({
	createdAt: isoTime(b.createdAt),
	id: String(b.id),
	name: b.name ?? "",
	sizeBytes: b.sizeBytes ?? 0,
	status: BACKUP_STATUSES.has(b.status as HostBackupStatus)
		? (b.status as HostBackupStatus)
		: "failed",
});

export async function listBackups(id: string): Promise<HostBackupList> {
	const { target } = await managed(id);
	const answer = await hostCall<{ backups?: PanelBackup[] }>(
		target,
		"GET",
		"/backups"
	);
	return { items: (answer.backups ?? []).map(toBackup) };
}

export async function createBackup(
	id: string,
	name: string,
	log: LogHost
): Promise<HostBackup> {
	const { host, target } = await managed(id, true);
	const made = await runLogged(
		log,
		`started backup "${name}" of ${host.name}`,
		() => hostCall<PanelBackup>(target, "POST", "/backups", { json: { name } })
	);
	return toBackup(made);
}

const BACKUP_ID_RE = /^[A-Za-z0-9_.-]{1,80}$/;

function backupPath(backupId: string): string {
	if (!BACKUP_ID_RE.test(backupId)) {
		throw badRequest("Not a backup id");
	}
	return `/backups/${encodeURIComponent(backupId)}`;
}

/** Puts a backup's files back. The game stops for it, as with a power action. */
export async function restoreBackup(
	id: string,
	backupId: string,
	input: ForceInput,
	log: LogHost
): Promise<HostChange> {
	const path = `${backupPath(backupId)}/restore`;
	const server = await managed(id, true);
	await assertNobodyPlays(server, input);
	return runChange(
		log,
		`restored backup ${backupId} of ${server.host.name}${whyOf(input)}`,
		() =>
			hostCall(server.target, "POST", path, { timeoutMs: BACKUP_TIMEOUT_MS })
	);
}

export async function deleteBackup(
	id: string,
	backupId: string,
	log: LogHost
): Promise<HostChange> {
	const path = backupPath(backupId);
	const { host, target } = await managed(id, true);
	return runChange(log, `deleted backup ${backupId} of ${host.name}`, () =>
		hostCall(target, "DELETE", path, { timeoutMs: BACKUP_TIMEOUT_MS })
	);
}
