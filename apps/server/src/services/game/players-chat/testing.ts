// Shared helpers of the players-chat test suites (test-only; never imported by the app).
import { GameServerModel } from "@hype/db";
import type { EventResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearCache } from "../../stats/cache";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { FlushResult, OutboxRow, SimServer } from "../testing/sim";

/** Non-`Game*` models whose unique indexes these suites rely on. */
export const PLAYERS_CHAT_MODELS = [
	"Activity",
	"ChatMessage",
	"Event",
	"Marriage",
	"MarriageProposal",
	"ServerNews",
	"ServerPlaytime",
	"SupportCounter",
	"SupportReport",
	"SupportTicket",
] as const;

export const A = "76561198000000101";
export const B = "76561198000000102";
export const C = "76561198000000103";

export async function setupPlayersChat(): Promise<App> {
	return await setupGameTests(PLAYERS_CHAT_MODELS);
}

export async function resetPlayersChat(): Promise<void> {
	await clearGameDb();
	clearCache("game:");
}

/** Result of `row` in a flush (throws when missing, to keep assertions short). */
export function resultOf(
	sim: SimServer,
	flush: FlushResult,
	row: OutboxRow
): EventResult {
	const r = flush.results.get(sim.eventId(row.seq));
	if (!r) {
		throw new Error(`no result for ${row.type} #${row.seq}`);
	}
	return r;
}

/** All results of `row` across every response of a flush (duplicates, concurrency). */
export function allResultsOf(
	sim: SimServer,
	flush: FlushResult,
	row: OutboxRow
): EventResult[] {
	const id = sim.eventId(row.seq);
	return flush.responses.flatMap(
		(r) => r.body?.results.filter((x) => x.id === id) ?? []
	);
}

export async function addressOf(sim: SimServer): Promise<string> {
	const s = await GameServerModel.findById(sim.serverId).lean();
	return s?.address ?? "";
}

export async function getJson<T>(
	sim: SimServer,
	path: string
): Promise<{ body: T; status: number }> {
	const res = await sim.request("GET", path);
	const text = await res.text();
	return { body: (text ? JSON.parse(text) : null) as T, status: res.status };
}

/** A section body out of a `sim.snapshot()` response (empty object when missing). */
export function sectionOf<T = Record<string, unknown>>(
	snap: { body: Record<string, unknown> | null },
	name: string
): T {
	const sections = (snap.body?.sections ?? {}) as Record<string, unknown>;
	return (sections[name] ?? {}) as T;
}
