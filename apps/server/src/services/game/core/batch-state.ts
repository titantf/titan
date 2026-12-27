// State of one `POST /events:batch` request shared by its events (ARCHITECTURE.md
// §5.3) and the stored `GameEvent` row shape a duplicate is answered from
// (types only).
import type { Notice, StoredStatus } from "@hype/game-contract";

import type { TeamReports } from "./batch-teams";
import type { GameServerCtx, InstallCtx } from "./types";

/** The part of a stored `GameEvent` row that answers a re-sent event. */
export interface StoredRow {
	appliedAt?: Date | null;
	bootId?: string | null;
	code?: string | null;
	message?: string | null;
	notices?: Notice[] | null;
	payloadHash: string;
	result?: unknown;
	status: StoredStatus;
}

/** State shared by the events of one batch request. */
export interface BatchState {
	/** Highest player count of the `server.heartbeat`s in this batch (corroboration). */
	readonly batchPlayers: number;
	/** Players with a `session.start` in this batch (referenced presence may still arrive). */
	readonly batchStarts: ReadonlySet<string>;
	/**
	 * performance.now() of the batch time budget: an event transaction does not
	 * start another attempt after it (tx.ts). Absent = unbounded (hand-built states).
	 */
	deadline?: number;
	/**
	 * Revs are raised once per batch (processBatch → `flushBatchRevs`) instead
	 * of one upsert per applied event. When false (default for hand-built
	 * states) each event bumps its own revs after commit.
	 */
	deferRevs?: boolean;
	readonly hot: Map<string, Record<string, string>>;
	readonly install: InstallCtx;
	log: (message: string, error?: unknown) => void;
	readonly notices: Notice[];
	readonly receivedAt: Date;
	readonly revs: Map<string, Record<string, string>>;
	readonly server: GameServerCtx;
	/** Session ids seen in applied/duplicate events (presence `lastSeenAt`). */
	readonly sessionIds: Set<string>;
	/**
	 * Rows of this batch's seqs (and their predecessors) that were already
	 * stored when the batch started: one `$in` read instead of a lookup per
	 * event. Absent = not stored then (a concurrent copy is still caught by
	 * the unique index). Optional for callers that build a BatchState by hand.
	 */
	stored?: Map<number, StoredRow>;
	/** Team changes the server tells in this batch (applied after the players' events). */
	readonly teamReports?: TeamReports;
	/** Seqs that reached a terminal status in this batch (chain check). */
	readonly terminal: Set<number>;
}
