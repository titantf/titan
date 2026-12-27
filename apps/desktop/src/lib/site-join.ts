// Going to a server from the website's components in the launcher: the party
// bar, "Your server is ready" and Join now (#2202). They hold titan.tf's
// steam://connect link; the launcher joins its address as Connect does, in the
// game that runs, because opened as a link it could start a second one.
import { CHALLENGE_PINGS_MAX } from "@hype/contracts/challenge-now-limits";

import { call } from "./tauri";
import { within } from "./time-limit";

const CONNECT = "steam://connect/";
const SERVER_ID = /^[0-9a-f]{24}$/u;
/** titan.tf takes nothing above it. */
const MAX_PING = 5000;
/** How long a press waits for the pings; without them titan.tf picks. */
const PINGS_MS = 4000;

type Join = (address: string) => void;
let join: Join | null = null;

/** What `connect_server` takes; "" for any other link. */
export const joinAddress = (connectUrl: string): string =>
	connectUrl.startsWith(CONNECT) ? connectUrl.slice(CONNECT.length) : "";

export function joinSiteServer(connectUrl: string): void {
	const address = joinAddress(connectUrl);
	if (address) {
		join?.(address);
	}
}

/** The app root joins (components/site-connect.tsx). */
export function onSiteJoin(next: Join): () => void {
	join = next;
	return () => {
		if (join === next) {
			join = null;
		}
	};
}

/** The answers of `ping_servers` by server id, as titan.tf reads them. */
export function pingsById(
	servers: readonly { address: string; serverId: string }[],
	pings: readonly { address: string; ms: number | null }[]
): Record<string, number> {
	const ids = new Map(servers.map((s) => [s.address, s.serverId]));
	const known = pings.flatMap(({ address, ms }) => {
		const id = ids.get(address) ?? "";
		return ms !== null && SERVER_ID.test(id)
			? [[id, Math.min(MAX_PING, Math.max(0, Math.round(ms)))] as const]
			: [];
	});
	return Object.fromEntries(known.slice(0, CHALLENGE_PINGS_MAX));
}

async function ping(): Promise<Record<string, number>> {
	const live = (await call("list_servers")).filter((server) => server.live);
	const addresses = [...new Set(live.map((server) => server.address))];
	return pingsById(live, await call("ping_servers", { addresses }));
}

/** This PC's pings, for the server "Challenge now" picks. */
export const measuredPings = (): Promise<Record<string, number>> =>
	within(ping(), PINGS_MS, "The pings are late.").catch(() => ({}));
