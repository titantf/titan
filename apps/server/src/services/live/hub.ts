// Live hint hub: one per API process (`GET /api/live`, routes/live.ts).
//
// The feed (./feed.ts) publishes one entry per change it maps (./mapper.ts);
// every open stream (./connection.ts) subscribes. An entry is a HINT: a topic
// name, optionally the id of one record, and who may hear about it. It never
// carries a field of the record that changed, so a frame cannot leak data:
// the client refetches through the normal, authorised GET routes.
//
// Who may hear a hint follows from the topic's scope and is fixed here, at
// publish time, not by the caller:
// - a public topic goes to every stream;
// - an own topic goes only to the streams of the users named with it (or,
//   for a record that belongs to nobody, such as the community challenge of
//   the week, to every signed-in stream). Without a user it is dropped;
// - an admin topic goes only to the streams of staff with the admin role.
import {
	type LiveAdminTopic,
	type LiveOwnTopic,
	type LivePublicTopic,
	type LiveTopic,
	liveScopeOf,
} from "@hype/contracts/live";

import { EventRing, type RingEntry } from "../../lib/event-ring";
import { CursorSeal } from "./cursor";

/** Who receives a hint. */
export type LiveAudience =
	| { kind: "admin" }
	| { kind: "public" }
	/** Every signed-in stream (a shared record shown on a signed-in view). */
	| { kind: "signed-in" }
	| { kind: "users"; userIds: readonly string[] };

export type LiveHubEvent =
	| { audience: LiveAudience; id?: string; kind: "hint"; topic: LiveTopic }
	/** The feed lost its place: every client refetches what it shows live. */
	| { kind: "reset" };

export interface LiveHubEntry extends RingEntry<LiveHubEvent> {
	/** When it was published, on the hub's own clock. */
	at: number;
}

/** What a mapper route asks the hub to publish. */
export type LiveHintSpec =
	| { id?: string; topic: LiveAdminTopic | LivePublicTopic }
	/**
	 * For `users`, the owners of the changed record (ids that are not set are
	 * skipped). An `id` names a record all of them may open, as a chat's.
	 */
	| {
			id?: string;
			topic: LiveOwnTopic;
			users: readonly (string | null | undefined)[];
	  }
	/** A record that belongs to no user, shown on a signed-in view. */
	| { everyone: true; topic: LiveOwnTopic };

/** Entries kept for replay: a few minutes at the site's change rate. */
export const LIVE_RING_SIZE = 2000;

/** A hint id names one record: an ObjectId, a number or `<type>:<id>`. */
const HINT_ID_RE = /^[A-Za-z0-9:._-]{1,64}$/;
const USER_ID_RE = /^[a-f0-9]{24}$/;

/** The id of a hint, left out when it is none. */
const idPart = (id: unknown): { id?: string } =>
	typeof id === "string" && HINT_ID_RE.test(id) ? { id } : {};

/** The hub event of a spec, or null when it may not be published. */
export function hintEventOf(spec: LiveHintSpec): LiveHubEvent | null {
	const scope = liveScopeOf(spec.topic);
	if (scope === "own") {
		if ("everyone" in spec) {
			return spec.everyone === true
				? { audience: { kind: "signed-in" }, kind: "hint", topic: spec.topic }
				: null;
		}
		if (!("users" in spec)) {
			return null;
		}
		const userIds = [
			...new Set(
				spec.users.filter(
					(user): user is string =>
						typeof user === "string" && USER_ID_RE.test(user)
				)
			),
		];
		// No owner known: nobody hears it (never everybody).
		return userIds.length > 0
			? {
					audience: { kind: "users", userIds },
					kind: "hint",
					topic: spec.topic,
					...idPart(spec.id),
				}
			: null;
	}
	if (scope === null || "users" in spec || "everyone" in spec) {
		return null;
	}
	return {
		audience: { kind: scope },
		kind: "hint",
		topic: spec.topic,
		...idPart(spec.id),
	};
}

export class LiveHub extends EventRing<LiveHubEvent, LiveHubEntry> {
	/** Since when the hub hears every change (`now`), null before the feed ran. */
	private heardSince: number | null = null;
	private readonly now: () => number;
	private readonly seal = new CursorSeal();

	constructor(size = LIVE_RING_SIZE, now = () => performance.now()) {
		super(size);
		this.now = now;
	}

	protected override entryOf(event: LiveHubEvent, seq: number): LiveHubEntry {
		return { at: this.now(), event, seq };
	}

	/** The feed delivers. A gap in it later on is published as a `reset`. */
	heard(): void {
		this.heardSince ??= this.now();
	}

	/**
	 * The position the hub was at `ageMs` ago, for a client that has no cursor
	 * yet but knows since when it has been reading (#2535). Null when the hub
	 * cannot tell: it did not listen yet, or the ring starts later.
	 */
	positionAt(ageMs: number): number | null {
		const from = this.now() - ageMs;
		if (this.heardSince === null || this.heardSince > from) {
			return null;
		}
		const next = this.ring.find((entry) => entry.at >= from);
		if (!next) {
			return this.head();
		}
		return next === this.ring[0] && next.seq > 1 ? null : next.seq - 1;
	}

	/** Cursor of position `seq` (default: now), sealed (./cursor.ts). */
	override cursor(seq = this.head()): string {
		return this.seal.seal(seq);
	}

	/** Position of a cursor of THIS hub, or null (another process, changed, ahead of us). */
	override parse(cursor: string | null | undefined): number | null {
		const seq = this.seal.open(cursor);
		return seq !== null && seq <= this.head() ? seq : null;
	}

	/** Publish the hint of `spec`; null when the spec may not be published. */
	hint(spec: LiveHintSpec): LiveHubEntry | null {
		const event = hintEventOf(spec);
		return event ? this.publish(event) : null;
	}

	/** Tell every stream to refetch (the feed could not replay a gap). */
	reset(): LiveHubEntry {
		return this.publish({ kind: "reset" });
	}
}

// `bun --hot` re-evaluates modules: the hub is process-wide state.
const registry = globalThis as { __hypeLiveHub?: LiveHub };

/** The process-wide hub. */
export function liveHub(): LiveHub {
	registry.__hypeLiveHub ??= new LiveHub();
	return registry.__hypeLiveHub;
}
