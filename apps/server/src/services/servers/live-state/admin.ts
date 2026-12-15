// Staff view of a server's live state (admin servers page): online or
// offline since when, last A2S answer, last plugin event, sources and the
// A2S round-trip time.

import type { ServerLiveSource } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { isLive } from "./state";
import type { LiveState } from "./types";

export interface LiveStatusDto {
	/** Why the last A2S poll failed ("" after an answer). */
	a2sError: string;
	/** Last A2S answer. */
	lastA2sAt: string | null;
	/** Last plugin event or snapshot applied, and its type. */
	lastPluginAt: string | null;
	lastPluginEvent: string;
	/** Last full plugin snapshot (reconcile). */
	lastSnapshotAt: string | null;
	/** Consecutive missed A2S polls. */
	misses: number;
	online: boolean;
	/** The A2S poller polled this server within the last minute. */
	polled: boolean;
	revision: number;
	/** A2S_INFO round trip of the last answer (ms). */
	rttMs: number | null;
	/** Last online/offline transition. */
	since: string | null;
	/** Who last set the public info, the counts, the player list and the round state. */
	sources: {
		counts: ServerLiveSource | null;
		info: ServerLiveSource | null;
		list: ServerLiveSource | null;
		round: ServerLiveSource | null;
	};
}

/** Null when the server never answered A2S nor sent plugin data. */
export function toLiveStatusDto(
	doc: LiveState | undefined,
	now = new Date()
): LiveStatusDto | null {
	if (!doc) {
		return null;
	}
	const polledAt = doc.a2s.polledAt ? new Date(doc.a2s.polledAt) : null;
	return {
		a2sError: doc.a2s.error,
		lastA2sAt: isoOrNull(doc.a2s.answeredAt),
		lastPluginAt: isoOrNull(doc.plugin.at),
		lastPluginEvent: doc.plugin.type,
		lastSnapshotAt: isoOrNull(doc.plugin.snapshotAt),
		misses: doc.misses,
		online: isLive(doc, now),
		polled: Boolean(polledAt && now.getTime() - polledAt.getTime() < 60_000),
		revision: doc.revision,
		rttMs: doc.a2s.rttMs,
		since: isoOrNull(doc.since),
		sources: {
			counts: doc.stamps.counts?.source ?? null,
			info: doc.stamps.info?.source ?? null,
			list: doc.stamps.list?.source ?? null,
			round: doc.stamps.round?.source ?? null,
		},
	};
}
