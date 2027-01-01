// Shared by the quests-law suites (quests-law*.test.ts): quests, items, a
// campaign and joined players. Test-only; never imported by the app.
import { expect } from "bun:test";
import {
	GameMissionDefModel,
	GameQuestDefModel,
	GameQuestStateModel,
	type mongoose,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	StoreItemModel,
} from "@hype/db";
import { type EventResult, QuestsSectionSchema } from "@hype/game-contract";

import type { SimServer } from "../testing/sim";

/* --------------------------------- helpers --------------------------------- */

export type Oid = mongoose.Types.ObjectId;

let legacyCounter = 9000;

export async function quest(
	fields: {
		code?: string;
		description?: string;
		enabled?: boolean;
		filter?: unknown;
		points?: number;
		retired?: boolean;
		reward?: number;
		type?: string;
	} = {}
): Promise<Oid> {
	legacyCounter += 1;
	const q = await QuestModel.create({
		description: fields.description ?? `Quest ${legacyCounter}`,
		enabled: fields.enabled ?? true,
		filter: fields.filter,
		legacyId: legacyCounter,
		points: fields.points ?? 10,
		reward: fields.reward ?? 5,
	});
	await GameQuestDefModel.create({
		code: fields.code ?? "kill",
		questId: q._id,
		retired: fields.retired ?? false,
		type: fields.type ?? "PvP",
	});
	return q._id as Oid;
}

export async function storeItem(fields: {
	function?: string;
	name: string;
	price?: number;
	quality?: string;
	type: string;
}) {
	legacyCounter += 1;
	return await StoreItemModel.create({
		function: "",
		legacyId: legacyCounter,
		price: 0,
		quality: "Rare",
		...fields,
	});
}

export const profileOf = (steamId: string) =>
	ProfileModel.findOne({ steamId }).lean<{
		credits?: number;
		gems?: number;
		score?: number;
		stats?: { questsCompleted?: number };
		userId: Oid;
		yellowgems?: number;
	}>();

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

export async function run(
	sim: SimServer,
	type: string,
	steamId: string | null,
	payload: Record<string, unknown>,
	options: { immediate?: boolean; occurredAt?: number } = {}
): Promise<EventResult | undefined> {
	const row = sim.emit(type, steamId, payload, options);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

export async function questsSection(sim: SimServer, steamId: string) {
	const snap = await sim.snapshot(steamId, { sections: ["quests"] });
	expect(snap.status).toBe(200);
	const sections = snap.body?.sections as Record<string, unknown>;
	return QuestsSectionSchema.parse(sections.quests);
}

export async function activeQuests(steamId: string) {
	return await PlayerQuestModel.find({ status: 0, steamId })
		.sort({ receivedAt: 1, _id: 1 })
		.lean();
}

/** Give a player an active quest directly (as the website import would). */
export async function hold(steamId: string, questId: Oid, progress = 0) {
	const p = await profileOf(steamId);
	const pq = await PlayerQuestModel.create({
		progress,
		questId,
		receivedAt: new Date(Date.now() - 60_000),
		status: 0,
		steamId,
		userId: p?.userId,
	});
	return String(pq._id);
}

/** Mark the player's last drop as recent so no drop happens during a test. */
export async function noDrop(steamId: string) {
	const p = await profileOf(steamId);
	await GameQuestStateModel.updateOne(
		{ userId: p?.userId },
		{ $set: { lastDropAt: new Date(), steamId } },
		{ upsert: true }
	);
}

/* --------------------------------- missions --------------------------------- */

export async function missionDefs() {
	await GameMissionDefModel.create([
		{
			code: "kill",
			gamemode: "PvP",
			key: "kills",
			name: "Get kills",
			points: 50,
			score: 1,
		},
		{
			code: "capture",
			gamemode: "All",
			key: "caps",
			map: "pl_upward,pl_badwater",
			name: "Capture",
			points: 3,
			score: 5,
		},
		{
			code: "heal",
			enabled: false,
			gamemode: "All",
			key: "off",
			name: "Disabled",
			points: 1,
		},
		{
			code: "kill",
			gamemode: "Zombie",
			key: "zombies",
			name: "Zombie kills",
			points: 10,
		},
	]);
}
