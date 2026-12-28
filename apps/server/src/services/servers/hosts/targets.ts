// Which panel manages the machine of a registry server, read from the
// environment on every call (titantf/titan#666). Nothing is set by default, so
// every server shows as "not connected" and nothing can reach a machine.
//
// Alchemy, for servers made there (`alchemyId` on the registry row):
//   ALCHEMY_API_URL       https origin of the Alchemy API
//   ALCHEMY_API_KEY       key (production: ALCHEMY_API_KEY_FILE)
//   ALCHEMY_WRITES=on     allow console commands, power, file and backup changes
//
// titan host agent, on our own machines (`<KEY>` is the server's short name,
// for example MVM or MULTIMOD, and the `{id}` in the agent's paths):
//   TITAN_HOSTAGENT_<KEY>_URL      https, or http on this machine (SSH tunnel)
//   TITAN_HOSTAGENT_<KEY>_TOKEN    bearer token (production: _TOKEN_FILE,
//                                  the secret file hostagent_<key>_token)
//   TITAN_HOSTAGENT_<KEY>_SERVER   registry id of the game server it runs
//   TITAN_HOSTAGENT_<KEY>_WRITES=on
//
// Test servers staff make themselves (titantf/titan#667), on the same Alchemy:
//   ALCHEMY_TEST_API_KEY  its own key (production: ALCHEMY_TEST_API_KEY_FILE),
//                         which may create a few servers and sees only those.
//                         Never the key above: it reaches the live servers.
//
// Without `..._WRITES=on` a connected server is read only: status, console
// lines and files can be read, nothing can be changed.
import type { HostKind } from "@hype/contracts/staff-server-hosts";
import { isObjectIdString } from "@hype/db/lib/text";

export interface HostTarget {
	baseUrl: string;
	kind: HostKind;
	/** The `{id}` in `/api/servers/{id}/...`. */
	remoteId: string;
	token: string;
	writes: boolean;
}

export type Env = Readonly<Record<string, string | undefined>>;

const AGENT_URL_RE = /^TITAN_HOSTAGENT_([A-Z0-9]{1,32})_URL$/;
const LOOPBACK_RE = /^(?:localhost|127\.0\.0\.1|\[::1\])$/;
const REMOTE_ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const TRAILING_SLASHES_RE = /\/+$/;

/** The origin of a panel address, or null: https, or plain http on this machine. */
export function panelOrigin(raw: string | undefined): string | null {
	if (!raw) {
		return null;
	}
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return null;
	}
	const local = url.protocol === "http:" && LOOPBACK_RE.test(url.hostname);
	if (!(url.protocol === "https:" || local) || url.username || url.password) {
		return null;
	}
	return `${url.origin}${url.pathname.replace(TRAILING_SLASHES_RE, "")}`;
}

const on = (value: string | undefined) => value?.trim().toLowerCase() === "on";

interface AgentEntry {
	key: string;
	problem: string | null;
	target: HostTarget | null;
}

/** Host agents by the registry id of their game server. */
export function agentsByServer(env: Env): Map<string, AgentEntry> {
	const agents = new Map<string, AgentEntry>();
	for (const name of Object.keys(env).sort()) {
		const key = AGENT_URL_RE.exec(name)?.[1];
		if (!key) {
			continue;
		}
		const at = (part: string) => env[`TITAN_HOSTAGENT_${key}_${part}`]?.trim();
		const server = at("SERVER") ?? "";
		if (!isObjectIdString(server)) {
			continue;
		}
		const baseUrl = panelOrigin(at("URL"));
		const token = at("TOKEN") ?? "";
		let problem: string | null = null;
		if (!baseUrl) {
			problem = "The host agent's address is not https or on this machine.";
		} else if (!token) {
			problem = "The host agent's token is not set on the Titan server.";
		}
		agents.set(server.toLowerCase(), {
			key,
			problem,
			target:
				baseUrl && token
					? {
							baseUrl,
							kind: "agent",
							remoteId: key.toLowerCase(),
							token,
							writes: on(at("WRITES")),
						}
					: null,
		});
	}
	return agents;
}

export interface Resolved {
	kind: HostKind | null;
	problem: string | null;
	target: HostTarget | null;
}

/** The Alchemy account of the test servers; null when its key is not set. */
export function testPanel(
	env: Env
): Pick<HostTarget, "baseUrl" | "token"> | null {
	const baseUrl = panelOrigin(env.ALCHEMY_API_URL);
	const token = env.ALCHEMY_TEST_API_KEY?.trim() ?? "";
	// The key of the live servers must never make, wipe or delete one.
	if (!(baseUrl && token) || token === env.ALCHEMY_API_KEY?.trim()) {
		return null;
	}
	return { baseUrl, token };
}

/** One test server's panel; the caller knows that the id is a test server. */
export function testTarget(env: Env, id: string): HostTarget | null {
	const panel = testPanel(env);
	return panel && isObjectIdString(id)
		? { ...panel, kind: "alchemy", remoteId: id, writes: true }
		: null;
}

const NOT_CONNECTED =
	"Not connected: this server's machine has no panel set up on the Titan server yet.";

/** The panel of one registry server: the host agent first, then Alchemy. */
export function resolveTarget(
	server: { _id: unknown; alchemyId?: string | null },
	env: Env,
	agents = agentsByServer(env)
): Resolved {
	const agent = agents.get(String(server._id).toLowerCase());
	if (agent) {
		return { kind: "agent", problem: agent.problem, target: agent.target };
	}
	const alchemyId = server.alchemyId?.trim();
	if (!alchemyId) {
		return { kind: null, problem: NOT_CONNECTED, target: null };
	}
	const baseUrl = panelOrigin(env.ALCHEMY_API_URL);
	const token = env.ALCHEMY_API_KEY?.trim() ?? "";
	if (!(baseUrl && token && REMOTE_ID_RE.test(alchemyId))) {
		return {
			kind: "alchemy",
			problem: "The Alchemy API address or key is not set on the Titan server.",
			target: null,
		};
	}
	return {
		kind: "alchemy",
		problem: null,
		target: {
			baseUrl,
			kind: "alchemy",
			remoteId: alchemyId,
			token,
			writes: on(env.ALCHEMY_WRITES),
		},
	};
}
