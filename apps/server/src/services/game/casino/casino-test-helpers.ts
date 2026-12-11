// Helpers shared by the game casino suites (casino.test.ts, expire-queue.test.ts).
import { ProfileModel } from "@hype/db";
import type { EventResult } from "@hype/game-contract";

import type { SimServer } from "../testing/sim";

export const IMM = { immediate: true };

/** Connect players (heartbeat corroborates them) and give them balances. */
export async function join(
	sim: SimServer,
	players: readonly string[],
	balances: { credits?: number; luckycoins?: number } = {}
) {
	for (const p of players) {
		sim.connect(p, `Name ${p.slice(-2)}`);
	}
	await sim.heartbeat();
	await sim.drain();
	await ProfileModel.updateMany(
		{ steamId: { $in: players } },
		{
			$set: {
				credits: balances.credits ?? 100_000,
				luckycoins: balances.luckycoins ?? 100,
			},
		}
	);
}

export async function credits(steamId: string): Promise<number> {
	const p = await ProfileModel.findOne({ steamId }, { credits: 1 }).lean();
	return p?.credits ?? -1;
}

export async function luckycoins(steamId: string): Promise<number> {
	const p = await ProfileModel.findOne({ steamId }, { luckycoins: 1 }).lean();
	return p?.luckycoins ?? -1;
}

/** Emit one event, flush, and return its result. */
export async function run(
	sim: SimServer,
	type: string,
	steamId: string | null,
	payload: Record<string, unknown>,
	flush: Parameters<SimServer["flush"]>[0] = {}
): Promise<EventResult> {
	const row = sim.emit(type, steamId, payload, IMM);
	const res = await sim.flush(flush);
	const r = res.results.get(sim.eventId(row.seq));
	if (!r) {
		throw new Error(`no result for ${type}`);
	}
	return r;
}

export const ok = <T>(r: EventResult): T => {
	if (r.status !== "applied" && r.status !== "duplicate") {
		throw new Error(`${r.status} ${r.code ?? ""} ${r.message ?? ""}`);
	}
	return r.result as T;
};
