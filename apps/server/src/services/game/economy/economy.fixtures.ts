// Shared harness of the economy domain suites (economy.test.ts,
// economy-loot.test.ts): the game app with the reward plugins, simulated
// servers, players and the lookups the assertions use.
import { beforeAll, beforeEach } from "bun:test";
import {
	GameServerModel,
	LedgerEntryModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import type { EventResult } from "@hype/game-contract";
import type { App } from "../../../app";
import type { GameServerDoc } from "../core/trust";
import { toServerCtx } from "../core/trust";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";
import { clearBoostCache, serverBoostState, xpBonusPct } from "./boosts";
import { localTime } from "./clock";
import { CHEST_ITEM_IDS } from "./levelup";
import { clearReadCaches } from "./reads";

export const A = "76561198000004321";
export const B = "76561198000000001";
export const C = "76561198000000002";

let app: App;

/** Boots the game app once and clears the game data, boost and read caches before each test (register at the top level). */
export function setupEconomyTests(): void {
	beforeAll(async () => {
		app = await setupGameTests(["GameOdditySpawn", "GameSupplyRoll"], {
			rewardPlugins: true,
		});
	}, 120_000);

	beforeEach(async () => {
		await clearGameDb();
		clearBoostCache();
		clearReadCaches();
	});
}

/** A simulated game server on the suite's app. */
export const simServer = (options?: Parameters<typeof createSimServer>[1]) =>
	createSimServer(app, options);

/* --------------------------------- helpers --------------------------------- */

export const profileOf = (steamId: string) =>
	ProfileModel.findOne({ steamId }).lean();

export async function ledger(steamId: string) {
	const p = await profileOf(steamId);
	return p ? LedgerEntryModel.countDocuments({ userId: p.userId }) : 0;
}

export async function serverCtx(sim: SimServer) {
	const doc = await GameServerModel.findById(sim.serverId).lean();
	return toServerCtx(doc as unknown as GameServerDoc);
}

/** XP multiplier (×100 bonus) the server applies to `steamId` now (no session time). */
export async function bonusPct(sim: SimServer, steamId: string, at: Date) {
	clearBoostCache();
	const server = await serverCtx(sim);
	const state = await serverBoostState(server, at);
	clearBoostCache();
	const p = await profileOf(steamId);
	return xpBonusPct({
		local: localTime(at, server.region),
		name: p?.name ?? "",
		sessionSeconds: 0,
		state,
		userId: String(p?.userId),
	});
}

export const boosted = (baseXp: number, pct: number) =>
	Math.floor((baseXp * 1000 * (100 + pct)) / 100 / 1000);

export function resultOf(
	sim: SimServer,
	responses: { body: { results: EventResult[] } | null }[],
	seq: number
) {
	const id = sim.eventId(seq);
	return responses.map((r) => r.body?.results.find((x) => x.id === id));
}

export async function seedChests() {
	await StoreItemModel.insertMany(
		Object.entries(CHEST_ITEM_IDS).map(([quality, legacyId]) => ({
			function: "Chest",
			legacyId,
			name: `${quality} Chest`,
			price: 100,
			quality,
			type: "Chest",
		}))
	);
}

/** Connect and flush so the player has a User + Profile. */
export async function joined(sim: SimServer, ...steamIds: string[]) {
	for (const id of steamIds) {
		sim.connect(id);
	}
	// More than 2 sessions need a heartbeat to corroborate presence (§5.4).
	if (steamIds.length > 2) {
		await sim.heartbeat();
	}
	await sim.flush();
}

export function loot(
	sim: SimServer,
	steamId: string,
	payload: Record<string, unknown>
) {
	return sim.emit("economy.loot", steamId, payload);
}
