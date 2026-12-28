// The Alchemy account of the test servers (titantf/titan#667): which servers
// it has, and the check every change passes first. A setup replaces plugins
// and configs, a reset wipes the disk: never on a server people play on.
import { isTestServerName } from "@hype/contracts/staff-test-servers";

import { HttpError, notFound } from "../../../lib/errors";
import { hostCall, panelCall } from "../hosts/client";
import { type HostTarget, testPanel, testTarget } from "../hosts/targets";

export const TEST_SERVERS_OFF = {
	code: "TEST_SERVERS_OFF",
	description: "The key for test servers is not set on the Titan server",
	status: 409,
};
export const NOT_A_TEST_SERVER = {
	code: "NOT_A_TEST_SERVER",
	description: "This is not a closed test server: Titan does not change it",
	status: 409,
};

const TEST_ACCOUNT_OFF =
	"Test servers are not set up yet: their Alchemy key is not set on the Titan server.";

/** The fields of an Alchemy server that are read here. */
export interface PanelServer {
	agentConnected?: boolean;
	autoHibernate?: { enabled?: boolean; idleMinutes?: number } | null;
	complimentary?: { inbound?: string; region?: string } | null;
	createdAt?: string | null;
	gameId?: string;
	id: string;
	name?: string;
	status?: string;
	statusMessage?: string | null;
}

/** Alchemy's address and key for test servers, or what is missing in words. */
export function testAccount(): {
	panel: ReturnType<typeof testPanel>;
	problem: string | null;
} {
	const panel = testPanel(process.env);
	return { panel, problem: panel ? null : TEST_ACCOUNT_OFF };
}

export function needPanel(): Pick<HostTarget, "baseUrl" | "token"> {
	const { panel, problem } = testAccount();
	if (!panel) {
		throw new HttpError(409, TEST_SERVERS_OFF.code, problem ?? undefined);
	}
	return panel;
}

/** TF2, no open player port, and the word "test" in its name. */
export const isTestServer = (server: PanelServer): boolean =>
	server.gameId === "tf2" &&
	server.complimentary?.inbound === "closed" &&
	isTestServerName(server.name ?? "");

/** Every server the account has, also the ones that are no test servers. */
export async function allPanelServers(): Promise<PanelServer[]> {
	const { servers } = await panelCall<{ servers?: PanelServer[] }>(
		needPanel(),
		"GET",
		"/servers"
	);
	return (servers ?? []).filter((server) => server.status !== "deleted");
}

/** The test servers there are, newest first. */
export const panelServers = async (): Promise<PanelServer[]> =>
	(await allPanelServers()).filter(isTestServer);

/** One test server as Alchemy has it now; refused when it is not one. */
export async function needTestServer(
	id: string
): Promise<{ server: PanelServer; target: HostTarget }> {
	needPanel();
	const target = testTarget(process.env, id);
	if (!target) {
		throw notFound("Test server not found");
	}
	const server = await hostCall<PanelServer>(target, "GET", "");
	if (!isTestServer(server)) {
		throw new HttpError(
			409,
			NOT_A_TEST_SERVER.code,
			NOT_A_TEST_SERVER.description
		);
	}
	return { server, target };
}
