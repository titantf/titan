// A process-local event log with replay: the base of the live hubs (chat:
// services/chat/live/hub.ts, live hints: services/live/hub.ts).
//
// Every published event gets a sequence number and stays in a ring buffer, so
// a consumer that was away for a moment (a browser reconnecting, a game
// server between two listen calls) continues exactly where it stopped. A
// cursor is `<boot>.<seq>`; `boot` changes with every process start, and a
// cursor of another boot, or one older than the ring, cannot be replayed (the
// consumer then reloads from the database). The live hint hub hands out
// sealed cursors instead, since its consumers are not all trusted
// (services/live/cursor.ts).
import { randomBytes } from "node:crypto";

export interface RingEntry<E> {
	event: E;
	seq: number;
}

const CURSOR_RE = /^(?<boot>[0-9a-f]{8})\.(?<seq>\d{1,15})$/u;

export class EventRing<E, T extends RingEntry<E> = RingEntry<E>> {
	readonly boot = randomBytes(4).toString("hex");
	private readonly listeners = new Set<(entry: T) => void>();
	private readonly ring: T[] = [];
	private readonly size: number;
	private seq = 0;

	constructor(size: number) {
		this.size = size;
	}

	/** The stored form of an event (subclasses add per-event state). */
	// biome-ignore lint/style/useThisInClassMethods: a hook that subclasses override
	protected entryOf(event: E, seq: number): T {
		return { event, seq } as T;
	}

	/** Sequence of the newest event (0 before the first). */
	head(): number {
		return this.seq;
	}

	/** Cursor of position `seq` (default: now). */
	cursor(seq = this.seq): string {
		return `${this.boot}.${seq}`;
	}

	/** Position of a cursor of THIS process, or null (other boot, malformed, ahead of us). */
	parse(cursor: string | null | undefined): number | null {
		const match = cursor ? CURSOR_RE.exec(cursor) : null;
		if (!match || match[1] !== this.boot) {
			return null;
		}
		const seq = Number(match[2]);
		return seq <= this.seq ? seq : null;
	}

	/**
	 * Events after `seq`, oldest first, or null when the ring no longer holds
	 * all of them (the consumer was away too long).
	 */
	since(seq: number): T[] | null {
		if (seq >= this.seq) {
			return seq === this.seq ? [] : null;
		}
		const oldest = this.ring[0]?.seq ?? this.seq + 1;
		if (seq + 1 < oldest) {
			return null;
		}
		return this.ring.slice(seq + 1 - oldest);
	}

	publish(event: E): T {
		this.seq += 1;
		const entry = this.entryOf(event, this.seq);
		this.ring.push(entry);
		if (this.ring.length > this.size) {
			this.ring.shift();
		}
		// A listener that throws must not stop the others.
		for (const listener of [...this.listeners]) {
			try {
				listener(entry);
			} catch {
				// consumers handle their own errors
			}
		}
		return entry;
	}

	subscribe(listener: (entry: T) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** Open subscriptions (health, tests). */
	listenerCount(): number {
		return this.listeners.size;
	}
}
