// Live chat hub: one per API process.
//
// Everything that happens in chat (a message committed, a message removed, a
// typing signal, players joining or leaving a server) is published here once,
// in the order MongoDB committed it (live/feed.ts reads the change stream).
// Website streams (routes/chat/stream.ts) and game-server listen calls
// (services/game/players-chat/chat.ts) subscribe instead of asking the
// database "anything new?" on a timer.
//
// Sequence numbers, the replay ring and cursors come from the shared event
// ring (lib/event-ring.ts): a consumer that was away for a moment (a game
// server between two listen calls, a browser reconnecting) continues exactly
// where it stopped, or reloads from the database when it cannot.
import { isDraining, onDrain } from "../../../lib/drain";
import { EventRing } from "../../../lib/event-ring";
import type { MapChangeRow } from "../map-changes";
import type { MapLineRow } from "../map-lines";
import type { StoredMention } from "../mentions";
import type { PlayerLineRow } from "../player-line-reads";

/** A stored chat line as the hub passes it on (lean `ChatMessage`). */
export interface ChatLiveRow {
	_id: { toString: () => string };
	channel: string;
	createdAt: Date;
	/** The writer's name in Discord, on lines from there only (#194). */
	discordName?: string | null;
	/** Their Discord username, when it stands beside that name (#2003). */
	discordUsername?: string | null;
	global?: boolean;
	map?: string;
	/** Absent on lines from before mentions were stored. */
	mentions?: StoredMention[] | null;
	message?: string;
	serverName?: string;
	steamId: string;
	styled?: string;
	web?: boolean;
}

export type ChatLiveEvent =
	/** `userId` blocked or unblocked someone: their streams read it again. */
	| { kind: "blocks"; userId: string }
	| { kind: "delete"; id: string }
	/** A map started on a server (its channel shows a marker). */
	| { kind: "map"; row: MapChangeRow }
	/** A map line for the chat of the other game servers. */
	| { kind: "mapLine"; row: MapLineRow }
	| { kind: "message"; row: ChatLiveRow }
	/** Players joined, left or moved (a settled line, player-lines.ts). */
	| { kind: "presence"; row: PlayerLineRow }
	/** The feed lost its place: consumers reload from the database. */
	| { kind: "reset" }
	| { channel: string; kind: "typing"; steamId: string };

export interface ChatLiveEntry {
	event: ChatLiveEvent;
	/** Per-event cache of values that are the same for every consumer (DTOs). */
	memo: Map<string, unknown>;
	seq: number;
}

/** Events kept for replay. At chat rates this is several minutes. */
export const CHAT_RING_SIZE = 1000;

export class ChatHub extends EventRing<ChatLiveEvent, ChatLiveEntry> {
	constructor(size = CHAT_RING_SIZE) {
		super(size);
	}

	protected override entryOf(event: ChatLiveEvent, seq: number): ChatLiveEntry {
		return { event, memo: new Map(), seq };
	}

	/**
	 * Scan the events after `seq` for the ones `match` accepts, at most
	 * `limit`. `seq` in the result is how far the scan got (continue there).
	 * `gap` is set when the ring cannot replay from `seq`, or a `reset` came
	 * by: the consumer reloads from the database, then continues at `seq`.
	 */
	collect(
		seq: number,
		match: (entry: ChatLiveEntry) => boolean,
		limit: number
	): { entries: ChatLiveEntry[]; gap: boolean; seq: number } {
		const missed = this.since(seq);
		if (missed === null) {
			return { entries: [], gap: true, seq: this.head() };
		}
		const entries: ChatLiveEntry[] = [];
		let reached = seq;
		for (const entry of missed) {
			reached = entry.seq;
			if (entry.event.kind === "reset") {
				return { entries: [], gap: true, seq: reached };
			}
			if (match(entry)) {
				entries.push(entry);
				if (entries.length >= limit) {
					break;
				}
			}
		}
		return { entries, gap: false, seq: reached };
	}

	/**
	 * Resolves at the next event, after `ms`, when `signal` aborts or when
	 * the process starts to shut down (lib/drain.ts: a held listen call
	 * answers instead of holding the drain).
	 */
	changed(ms: number, signal?: AbortSignal): Promise<void> {
		if (ms <= 0 || signal?.aborted || isDraining()) {
			return Promise.resolve();
		}
		return new Promise((resolve) => {
			const finish = () => {
				clearTimeout(timer);
				unsubscribe();
				offDrain();
				signal?.removeEventListener("abort", finish);
				resolve();
			};
			const timer = setTimeout(finish, ms);
			const unsubscribe = this.subscribe(finish);
			const offDrain = onDrain(finish);
			signal?.addEventListener("abort", finish, { once: true });
		});
	}
}

/**
 * Compute `build()` once per event and share it between consumers (author
 * cards and emotes of a message are the same for every viewer). A failed
 * build is not kept: the next consumer builds again.
 */
export function memoOf<T>(
	entry: ChatLiveEntry,
	key: string,
	build: () => T
): T {
	if (!entry.memo.has(key)) {
		const value = build();
		entry.memo.set(key, value);
		if (value instanceof Promise) {
			value.catch(() => {
				entry.memo.delete(key);
			});
		}
	}
	return entry.memo.get(key) as T;
}

// `bun --hot` re-evaluates modules: the hub is process-wide state.
const registry = globalThis as { __hypeChatHub?: ChatHub };

/** The process-wide hub. */
export function chatHub(): ChatHub {
	registry.__hypeChatHub ??= new ChatHub();
	return registry.__hypeChatHub;
}
