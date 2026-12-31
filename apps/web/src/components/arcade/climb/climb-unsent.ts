/**
 * Finished climbs the server has not answered for yet. They stay in this
 * browser with their Idempotency-Key until it does, so a lost connection, a
 * refresh or a closed tab costs no run, and sending one again never counts
 * it twice. A run the server would refuse as too old is dropped.
 */

import {
	type ClimbFinishInput,
	climbFinishSchema,
} from "@hype/contracts/climb";
import { CLIMB_LIMITS } from "@hype/contracts/climb-replay";
import { z } from "zod";

import { serverDate } from "@/lib/server-date";

const unsentSchema = z.object({
	body: climbFinishSchema,
	key: z.string().min(1),
	runId: z.string().min(1),
	/** When the server issued the run (ISO). */
	startedAt: z.string(),
});

export interface UnsentClimb {
	body: ClimbFinishInput;
	key: string;
	runId: string;
	startedAt: string;
}

/** Where the list is kept: a browser's localStorage, or a test's own. */
export type UnsentStorage = Pick<Storage, "getItem" | "setItem">;

export const UNSENT_KEY = "titan-arcade:climb:unsent";
/** A run is up to 100 KB of steps, so only the newest few are kept. */
const MOST = 5;

function browserStorage(): UnsentStorage | null {
	try {
		return localStorage;
	} catch {
		return null;
	}
}

function parsed(raw: string | null): unknown[] {
	try {
		const list: unknown = JSON.parse(raw ?? "[]");
		return Array.isArray(list) ? list : [];
	} catch {
		return [];
	}
}

/** The climbs still to send, oldest first. */
export function readUnsent(
	storage: UnsentStorage | null = browserStorage(),
	now: number = serverDate().getTime()
): UnsentClimb[] {
	let raw: string | null = null;
	try {
		raw = storage?.getItem(UNSENT_KEY) ?? null;
	} catch {
		return [];
	}
	return parsed(raw).flatMap((entry) => {
		const climb = unsentSchema.safeParse(entry);
		return climb.success &&
			now - Date.parse(climb.data.startedAt) < CLIMB_LIMITS.runTtlMs
			? [climb.data]
			: [];
	});
}

function write(storage: UnsentStorage | null, climbs: UnsentClimb[]) {
	try {
		storage?.setItem(UNSENT_KEY, JSON.stringify(climbs));
	} catch {
		// Private mode or a full disk: the climb is only sent from this page.
	}
}

export function keepUnsent(
	climb: UnsentClimb,
	storage: UnsentStorage | null = browserStorage()
) {
	const others = readUnsent(storage).filter((c) => c.runId !== climb.runId);
	write(storage, [...others, climb].slice(-MOST));
}

export function dropUnsent(
	runId: string,
	storage: UnsentStorage | null = browserStorage()
) {
	write(
		storage,
		readUnsent(storage).filter((c) => c.runId !== runId)
	);
}
