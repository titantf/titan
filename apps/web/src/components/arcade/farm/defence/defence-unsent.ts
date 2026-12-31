/**
 * Finished defence runs the server has not answered for yet. They stay in this
 * browser with their Idempotency-Key until it does, so a lost connection, a
 * refresh or a closed tab costs no run, and sending one again never pays
 * twice. A run the server would refuse as too old is dropped.
 */
import {
	type DefenceFinishInput,
	defenceFinishSchema,
} from "@hype/contracts/farm-defence";
import { DEFENCE_LIMITS } from "@hype/contracts/farm-defence-rules";
import { z } from "zod";

import { serverDate } from "@/lib/server-date";

const unsentSchema = z.object({
	body: defenceFinishSchema,
	key: z.string().min(1),
	runId: z.string().min(1),
	/** When the server issued the run (ISO). */
	startedAt: z.string(),
});

export interface UnsentDefence {
	body: DefenceFinishInput;
	key: string;
	runId: string;
	startedAt: string;
}

/** Where the list is kept: a browser's localStorage, or a test's own. */
export type UnsentStorage = Pick<Storage, "getItem" | "setItem">;

export const UNSENT_KEY = "titan-arcade:farm-defence:unsent";
/** A run is up to 100 KB of orders, so only the newest few are kept. */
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

/** The runs still to send, oldest first. */
export function readUnsent(
	storage: UnsentStorage | null = browserStorage(),
	now: number = serverDate().getTime()
): UnsentDefence[] {
	let raw: string | null = null;
	try {
		raw = storage?.getItem(UNSENT_KEY) ?? null;
	} catch {
		return [];
	}
	return parsed(raw).flatMap((entry) => {
		const run = unsentSchema.safeParse(entry);
		return run.success &&
			now - Date.parse(run.data.startedAt) < DEFENCE_LIMITS.runTtlMs
			? [run.data]
			: [];
	});
}

function write(storage: UnsentStorage | null, runs: UnsentDefence[]) {
	try {
		storage?.setItem(UNSENT_KEY, JSON.stringify(runs));
	} catch {
		// Private mode or a full disk: the run is only sent from this page.
	}
}

export function keepUnsent(
	run: UnsentDefence,
	storage: UnsentStorage | null = browserStorage()
) {
	const others = readUnsent(storage).filter((r) => r.runId !== run.runId);
	write(storage, [...others, run].slice(-MOST));
}

export function dropUnsent(
	runId: string,
	storage: UnsentStorage | null = browserStorage()
) {
	write(
		storage,
		readUnsent(storage).filter((r) => r.runId !== runId)
	);
}
