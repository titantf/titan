/**
 * Messages between the tabs of one browser over
 * `BroadcastChannel("hype-live")`. The leading tab relays what its stream
 * reports, the other tabs ask for the current state and report a changed
 * viewer (sign in or out), which makes the leader reopen the stream.
 */
import type { LiveHint } from "@hype/contracts/live";
import { isLiveTopic } from "@hype/contracts/live";

import type { LiveState, LiveStatus } from "./status-store";

export const LIVE_CHANNEL_NAME = "hype-live";

export type LiveRelayMessage =
	/** Leader: the stream state (also the answer to `ask`). */
	| { cursor: string | null; kind: "state"; state: LiveState }
	/** Leader: hints from the stream. */
	| { cursor: string | null; hints: LiveHint[]; kind: "hints" }
	/** Leader: hints may have been missed, refresh every live query. */
	| { cursor: string | null; kind: "resync" }
	/** A tab that just started asks the leader for the state. */
	| { kind: "ask" }
	/** A tab's viewer (user id, null when signed out). */
	| { kind: "viewer"; viewer: string | null };

/** The part of `BroadcastChannel` the relay uses. */
export interface RelayChannel {
	addEventListener: (
		type: "message",
		listener: (event: MessageEvent) => void
	) => void;
	close: () => void;
	postMessage: (message: LiveRelayMessage) => void;
}

const STATUSES: readonly LiveStatus[] = ["connecting", "open", "fallback"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

const isCursor = (value: unknown): value is string | null =>
	value === null || typeof value === "string";

const isState = (value: unknown): value is LiveState =>
	isRecord(value) &&
	STATUSES.includes(value.status as LiveStatus) &&
	Array.isArray(value.scopes);

const isHint = (value: unknown): value is LiveHint =>
	isRecord(value) &&
	typeof value.topic === "string" &&
	isLiveTopic(value.topic) &&
	(value.id === undefined || typeof value.id === "string");

/** A relay message, or null for anything else on the channel. */
export function readRelayMessage(data: unknown): LiveRelayMessage | null {
	if (!isRecord(data)) {
		return null;
	}
	switch (data.kind) {
		case "ask":
			return { kind: "ask" };
		case "viewer":
			return isCursor(data.viewer)
				? { kind: "viewer", viewer: data.viewer }
				: null;
		case "resync":
			return isCursor(data.cursor)
				? { cursor: data.cursor, kind: "resync" }
				: null;
		case "state":
			return isCursor(data.cursor) && isState(data.state)
				? { cursor: data.cursor, kind: "state", state: data.state }
				: null;
		case "hints":
			return isCursor(data.cursor) &&
				Array.isArray(data.hints) &&
				data.hints.every(isHint)
				? { cursor: data.cursor, hints: data.hints, kind: "hints" }
				: null;
		default:
			return null;
	}
}
