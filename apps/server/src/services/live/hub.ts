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
import type {
	LiveAdminTopic,
	LiveOwnTopic,
	LivePublicTopic,
	LiveTopic,
} from "@hype/contracts/live";
import { liveScopeOf } from "@hype/contracts/live";
import type { RingEntry } from "../../lib/event-ring";
import { EventRing } from "../../lib/event-ring";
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

export type LiveHubEntry = RingEntry<LiveHubEvent>;

/** What a mapper route asks the hub to publish. */
export type LiveHintSpec =
	| { id?: string; topic: LiveAdminTopic | LivePublicTopic }
	/** For `users`, the owners of the changed record (ids that are not set are skipped). */
	| { topic: LiveOwnTopic; users: readonly (string | null | undefined)[] }
	/** A record that belongs to no user, shown on a signed-in view. */
	| { everyone: true; topic: LiveOwnTopic };

/** Entries kept for replay: a few minutes at the site's change rate. */
export const LIVE_RING_SIZE = 2000;

/** A hint id names one record: an ObjectId, a number or `<type>:<id>`. */
const HINT_ID_RE = /^[A-Za-z0-9:._-]{1,64}$/u;
const USER_ID_RE = /^[a-f0-9]{24}$/u;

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
				}
			: null;
	}
	if (scope === null || "users" in spec || "everyone" in spec) {
		return null;
	}
	const id =
		typeof spec.id === "string" && HINT_ID_RE.test(spec.id)
			? spec.id
			: undefined;
	return {
		audience: { kind: scope },
		kind: "hint",
		topic: spec.topic,
		...(id === undefined ? {} : { id }),
	};
}

export class LiveHub extends EventRing<LiveHubEvent> {
	private readonly seal = new CursorSeal();

	constructor(size = LIVE_RING_SIZE) {
		super(size);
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
