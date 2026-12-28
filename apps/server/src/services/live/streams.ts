// The open live streams of this process: the caps a new stream must fit
// under, and the handles to end streams by session, user or all at once.
import { rateLimitSubjectIp } from "@hype/contracts/client-ip";

import { HttpError } from "../../lib/errors";
import type { LiveViewer } from "./audience";
import type { LiveCloseReason } from "./connection";

/** Open streams of one session: one per browser, more only without Web Locks. */
export const LIVE_STREAMS_PER_SESSION = 6;
/** Open streams of one user over all sessions (devices, apps). */
export const LIVE_STREAMS_PER_USER = 12;
/**
 * Open signed-out streams from one address (IPv6: one /64). A signed-in player
 * has the caps above: a school or a mobile network has many more than 30
 * players behind one address.
 */
export const LIVE_STREAMS_PER_IP = 30;
/**
 * Open streams from one network, signed in or not: an IPv4 address, or an IPv6
 * /48, the block one site or subscriber can get. Without it, one of them could
 * fill the whole process.
 */
export const LIVE_STREAMS_PER_NETWORK = 300;
/** Open streams of this process, everyone together. */
export const LIVE_STREAMS_MAX = 5000;
/** `Retry-After` of a refused stream (seconds). */
export const LIVE_RETRY_AFTER_SECONDS = 30;

export interface LiveStreamOwner {
	/** Client address as the rate limiter resolves it. */
	ip: string;
	/** True for a launcher that shows notifications itself (./launcher-presence.ts). */
	launcher?: boolean;
	/** True when the stream carries its user's web presence (the website asks for it). */
	presence: boolean;
	/** Session row id, or null for a signed-out stream. */
	sessionId: string | null;
	viewer: LiveViewer;
}

export interface OpenLiveStream extends LiveStreamOwner {
	/** End the stream (set once the connection exists). */
	close: (reason: LiveCloseReason) => void;
	/** The address bucket the cap on signed-out streams counts. */
	ipKey: string;
	/** Row of the running launcher while the stream is open. */
	launcherId: string | null;
	/** The IPv6 /48 the per-network cap counts (the address itself for IPv4). */
	networkKey: string;
	openedAt: number;
}

// `bun --hot` re-evaluates modules: open streams are process-wide state.
const registry = globalThis as { __hypeLiveStreams?: Set<OpenLiveStream> };
const streams = (): Set<OpenLiveStream> => {
	registry.__hypeLiveStreams ??= new Set();
	return registry.__hypeLiveStreams;
};

/** Open streams of this process (health, metrics, tests). */
export const liveStreamCount = (): number => streams().size;

/** The open streams (session watch, presence). Do not mutate. */
export const openLiveStreams = (): ReadonlySet<OpenLiveStream> => streams();

const refuse = (what: string): never => {
	throw new HttpError(
		429,
		"RATE_LIMITED",
		`Too many open live streams ${what}`
	);
};

/** Reserve a stream for `owner`, or answer 429. Release with `releaseLiveStream`. */
export function takeLiveStream(owner: LiveStreamOwner): OpenLiveStream {
	const open = streams();
	const ipKey = rateLimitSubjectIp(owner.ip);
	const networkKey = rateLimitSubjectIp(owner.ip, 48);
	const { userId } = owner.viewer;
	let ofSession = 0;
	let ofUser = 0;
	let ofIp = 0;
	let ofNetwork = 0;
	for (const stream of open) {
		if (owner.sessionId !== null && stream.sessionId === owner.sessionId) {
			ofSession += 1;
		}
		if (userId !== null && stream.viewer.userId === userId) {
			ofUser += 1;
		}
		if (stream.viewer.userId === null && stream.ipKey === ipKey) {
			ofIp += 1;
		}
		if (stream.networkKey === networkKey) {
			ofNetwork += 1;
		}
	}
	if (open.size >= LIVE_STREAMS_MAX) {
		refuse("on this server");
	}
	if (ofSession >= LIVE_STREAMS_PER_SESSION) {
		refuse("for this session");
	}
	if (ofUser >= LIVE_STREAMS_PER_USER) {
		refuse("for this account");
	}
	if (userId === null && ofIp >= LIVE_STREAMS_PER_IP) {
		refuse("from this address");
	}
	if (ofNetwork >= LIVE_STREAMS_PER_NETWORK) {
		refuse("from this network");
	}
	const stream: OpenLiveStream = {
		...owner,
		close: () => undefined,
		ipKey,
		launcherId: null,
		networkKey,
		openedAt: Date.now(),
	};
	open.add(stream);
	return stream;
}

export function releaseLiveStream(stream: OpenLiveStream): void {
	streams().delete(stream);
}

/** End the streams `match` accepts; returns how many. */
export function closeLiveStreams(
	reason: LiveCloseReason,
	match: (stream: OpenLiveStream) => boolean = () => true
): number {
	let ended = 0;
	for (const stream of [...streams()]) {
		if (match(stream)) {
			stream.close(reason);
			ended += 1;
		}
	}
	return ended;
}

/** End the streams of one session (sign-out, revoked or expired session). */
export const closeLiveSession = (sessionId: string): number =>
	closeLiveStreams("session", (stream) => stream.sessionId === sessionId);

/** End the streams of one user (role change, ban): the client reconnects and is checked again. */
export const closeLiveUser = (userId: string): number =>
	closeLiveStreams("session", (stream) => stream.viewer.userId === userId);
