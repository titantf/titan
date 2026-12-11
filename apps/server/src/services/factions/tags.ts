// Faction tags next to player names (leaderboards, profiles): one batched
// member lookup by SteamID or user id, then the factions in memory.
import type { FactionTagRef } from "@hype/contracts/factions";
import { FactionMemberModel, FactionModel, mongoose } from "@hype/db";

import { toTagRef } from "./dto";

type ObjectId = mongoose.Types.ObjectId;

async function tagsBy(
	field: "steamId" | "userId",
	ids: readonly string[]
): Promise<Map<string, FactionTagRef>> {
	const out = new Map<string, FactionTagRef>();
	const unique = [...new Set(ids.filter(Boolean))];
	if (unique.length === 0) {
		return out;
	}
	const values =
		field === "userId"
			? unique
					.filter((id) => mongoose.isObjectIdOrHexString(id))
					.map((id) => new mongoose.Types.ObjectId(id))
			: unique;
	const members = await FactionMemberModel.find({ [field]: { $in: values } })
		.select("factionId steamId userId")
		.lean<{ factionId: ObjectId; steamId?: string; userId: ObjectId }[]>();
	if (members.length === 0) {
		return out;
	}
	const factions = await FactionModel.find({
		_id: { $in: [...new Set(members.map((m) => String(m.factionId)))] },
	})
		.select("tag color name")
		.lean<{ _id: ObjectId; color: string; name: string; tag: string }[]>();
	const byId = new Map(factions.map((f) => [String(f._id), toTagRef(f)]));
	for (const m of members) {
		const ref = byId.get(String(m.factionId));
		const key = field === "userId" ? String(m.userId) : m.steamId;
		if (ref && key) {
			out.set(key, ref);
		}
	}
	return out;
}

/** Tags of the players with these SteamID64s (players in no faction are absent). */
export const factionTagsBySteamId = (steamIds: readonly string[]) =>
	tagsBy("steamId", steamIds);

/** Tags of the players with these user ids (players in no faction are absent). */
export const factionTagsByUserId = (userIds: readonly string[]) =>
	tagsBy("userId", userIds);

/** One player's tag, or null. */
export async function factionTagOfUser(
	userId: string | ObjectId
): Promise<FactionTagRef | null> {
	const map = await factionTagsByUserId([String(userId)]);
	return map.get(String(userId)) ?? null;
}

/**
 * Set `player.faction` on leaderboard rows (one lookup for the page). Rows
 * keep their order; players in no faction get `null`.
 */
export async function withFactionTags<
	T extends { player: { faction?: FactionTagRef | null; steamId: string } },
>(rows: T[]): Promise<T[]> {
	const tags = await factionTagsBySteamId(rows.map((r) => r.player.steamId));
	for (const row of rows) {
		row.player.faction = tags.get(row.player.steamId) ?? null;
	}
	return rows;
}
