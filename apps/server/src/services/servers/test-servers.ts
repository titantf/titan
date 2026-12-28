// Test servers staff make themselves on Alchemy (titantf/titan#667): list,
// create, set up again, reset, sleep and wake, auto-stop and delete. The setup
// itself takes minutes and is the `test-server-setup` job's
// (./test-servers/setup). Status, console, files and plugin upload are the
// server machines pages (./hosts), which know these servers too. Each change
// first asks Alchemy whether the server is a closed test server, and is in the
// staff log. Without a test key nothing can be made and nothing is called.
import type { HostChange } from "@hype/contracts/staff-server-hosts";
import {
	type TestServer,
	type TestServerCreated,
	type TestServerList,
	type TestServerPower,
	type TestServerRegion,
	type TestSetupState,
	testServerName,
	testServerRegionLabel,
} from "@hype/contracts/staff-test-servers";
import { TestServerModel, type TestServerRow } from "@hype/db";

import { HttpError, isDomainError } from "../../lib/errors";
import type { LogHost } from "./hosts";
import { runChange, runLogged } from "./hosts/change";
import {
	HOST_UNREACHABLE,
	hostCall,
	panelCall,
	panelCode,
} from "./hosts/client";
import { startSettings } from "./test-servers/pack";
import {
	allPanelServers,
	isTestServer,
	needPanel,
	needTestServer,
	type PanelServer,
	panelServers,
	testAccount,
} from "./test-servers/panel";

export const TEST_SERVERS_FULL = {
	code: "TEST_SERVERS_FULL",
	description: "There are as many test servers as the key allows",
	status: 409,
};
export const TEST_SERVER_NAME_TAKEN = {
	code: "TEST_SERVER_NAME_TAKEN",
	description: "A server with this name is already there or being made",
	status: 409,
};
export const TEST_SERVER_ASLEEP = {
	code: "TEST_SERVER_ASLEEP",
	description: "The test server must be on for this",
	status: 409,
};

/** Alchemy's machine for one: enough for TF2 with bots. */
const SIZE = "Standard_B2als_v2";
/** How long a create waits for Alchemy; the tests wait less. */
export const createWait = { ms: 60_000 };
const POWER_TIMEOUT_MS = 150_000;
const FULL_CODES = new Set(["admin_servers_max", "api_key_servers_max"]);

function toTestServer(
	server: PanelServer,
	row: TestServerRow | undefined
): TestServer {
	const { autoHibernate } = server;
	return {
		autoStopMinutes: autoHibernate?.enabled
			? (autoHibernate.idleMinutes ?? null)
			: null,
		createdAt: server.createdAt ?? null,
		id: server.id,
		name: server.name ?? "",
		region: testServerRegionLabel(server.complimentary?.region ?? ""),
		setup: row
			? { message: row.message, state: row.state, version: row.version }
			: null,
		status: server.status ?? "",
	};
}

export async function listTestServers(): Promise<TestServerList> {
	const { problem } = testAccount();
	if (problem) {
		return { items: [], problem };
	}
	const servers = await panelServers();
	const rows = await TestServerModel.find({
		serverId: { $in: servers.map((server) => server.id) },
	}).lean<TestServerRow[]>();
	const byId = new Map(rows.map((row) => [row.serverId, row]));
	return {
		items: servers.map((server) => toTestServer(server, byId.get(server.id))),
		problem: null,
	};
}

/** Hands the server to the setup job, which starts at `state`. */
const askSetup = (
	server: { id: string; name: string },
	state: TestSetupState
) =>
	TestServerModel.updateOne(
		{ serverId: server.id },
		{
			$set: {
				attempts: 0,
				checkedAt: null,
				message: "",
				name: server.name,
				open: true,
				requestedAt: new Date(),
				state,
			},
		},
		{ runValidators: true, upsert: true }
	);

/** Two names that differ in spaces or letter case only are one name. */
const nameKey = (name: string): string =>
	name.trim().replace(/\s+/g, " ").toLowerCase();

const nameTaken = (message: string) =>
	new HttpError(409, TEST_SERVER_NAME_TAKEN.code, message);

/**
 * A server of this name that a create without an answer left behind: a closed
 * test server Titan never asked a setup for. Null when the name is free. Any
 * other server of the name is refused: it is somebody's, or not ours to change.
 */
async function leftBehind(name: string): Promise<PanelServer | null> {
	const key = nameKey(name);
	const found = (await allPanelServers()).filter(
		(server) => nameKey(server.name ?? "") === key
	);
	if (found.length === 0) {
		return null;
	}
	if (!found.every(isTestServer)) {
		throw nameTaken(
			`A server named ${name} is already there and is no test server. Pick another name.`
		);
	}
	if (found.some((server) => server.status === "deleting")) {
		throw nameTaken(
			`A test server named ${name} is being deleted. Pick another name, or wait.`
		);
	}
	const known = await TestServerModel.exists({
		serverId: { $in: found.map((server) => server.id) },
	});
	if (known) {
		throw nameTaken(
			`A test server named ${name} is already there. Pick another name.`
		);
	}
	return found[0] ?? null;
}

/** No answer from Alchemy: the server may be there all the same. */
async function madeAnyway(name: string, error: unknown): Promise<PanelServer> {
	if (isDomainError(error) && error.code === HOST_UNREACHABLE.code) {
		const server = await leftBehind(name).catch(() => null);
		if (server) {
			return server;
		}
	}
	throw error;
}

function askAlchemy(
	name: string,
	region: TestServerRegion
): Promise<PanelServer> {
	return panelCall<{ server: PanelServer }>(
		needPanel(),
		"POST",
		"/admin/servers",
		{
			json: {
				gameId: "tf2",
				inbound: "closed",
				name,
				provider: "azure",
				region,
				size: SIZE,
				variables: startSettings(),
			},
			timeoutMs: createWait.ms,
		}
	).then(
		({ server }) => server,
		(error: unknown) => {
			if (FULL_CODES.has(panelCode(error))) {
				throw new HttpError(
					409,
					TEST_SERVERS_FULL.code,
					"There are as many test servers as allowed. Delete a test server first."
				);
			}
			return madeAnyway(name, error);
		}
	);
}

async function createOrAdopt(
	name: string,
	region: TestServerRegion,
	log: LogHost
): Promise<string> {
	// Throws when the list cannot be read: a second machine costs money.
	const left = await leftBehind(name);
	const action = left
		? `set up test server ${name}, which was already there`
		: `made test server ${name} in ${testServerRegionLabel(region)}`;
	return await runLogged(log, action, async () => {
		const server = left ?? (await askAlchemy(name, region));
		await askSetup({ id: server.id, name }, "waiting");
		return server.id;
	});
}

/** Names being made now: Alchemy lists a server only after a while. */
const making = new Set<string>();

export async function createTestServer(
	input: { name: string; region: TestServerRegion },
	log: LogHost
): Promise<TestServerCreated> {
	needPanel();
	const name = testServerName(input.name);
	const key = nameKey(name);
	if (making.has(key)) {
		throw nameTaken(`${name} is being made right now. Wait for it.`);
	}
	making.add(key);
	try {
		return { id: await createOrAdopt(name, input.region, log), ok: true };
	} finally {
		making.delete(key);
	}
}

const nameOf = (server: PanelServer) => server.name ?? server.id;

/** Puts SourceMod and the newest Titan plugins on it; its other files stay. */
export async function setUpTestServer(id: string, log: LogHost): Promise<void> {
	const { server } = await needTestServer(id);
	const name = nameOf(server);
	await runLogged(log, `set up test server ${name} again`, () =>
		askSetup({ id: server.id, name }, "waiting")
	);
}

/** Wipes every file on it; the job then sets it up as new. */
export async function resetTestServer(id: string, log: LogHost): Promise<void> {
	const { server } = await needTestServer(id);
	if (server.status !== "active" || server.agentConnected === false) {
		throw new HttpError(
			409,
			TEST_SERVER_ASLEEP.code,
			"It is not on. Wake it first, then reset it."
		);
	}
	const name = nameOf(server);
	await runLogged(log, `reset test server ${name} (all its files)`, () =>
		askSetup({ id: server.id, name }, "wiping")
	);
}

export async function setTestServerAutoStop(
	id: string,
	minutes: number | null,
	log: LogHost
): Promise<void> {
	const { server, target } = await needTestServer(id);
	await runLogged(
		log,
		minutes === null
			? `switched auto-stop of test server ${nameOf(server)} off`
			: `test server ${nameOf(server)} now stops after ${minutes} minutes without players`,
		() =>
			hostCall(target, "PATCH", "", {
				json: {
					autoHibernate:
						minutes === null
							? { enabled: false }
							: { enabled: true, idleMinutes: minutes },
				},
			})
	);
}

export async function powerTestServer(
	id: string,
	action: TestServerPower,
	log: LogHost
): Promise<HostChange> {
	const { server, target } = await needTestServer(id);
	const name = nameOf(server);
	return action === "sleep"
		? runChange(log, `put test server ${name} to sleep`, () =>
				hostCall(target, "POST", "/hibernate", { timeoutMs: POWER_TIMEOUT_MS })
			)
		: runChange(log, `woke test server ${name}`, () =>
				hostCall(target, "POST", "/wake", { timeoutMs: POWER_TIMEOUT_MS })
			);
}

/** Deletes the machine and its disk. */
export async function deleteTestServer(
	id: string,
	log: LogHost
): Promise<HostChange> {
	const { server, target } = await needTestServer(id);
	return await runChange(
		log,
		`deleted test server ${nameOf(server)}`,
		async () => {
			await hostCall(target, "DELETE", "", { timeoutMs: POWER_TIMEOUT_MS });
			await TestServerModel.deleteOne({ serverId: server.id });
		}
	);
}
