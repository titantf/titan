// Guild tags next to player names (leaderboards, profiles): one batched
// member lookup by SteamID or user id, then the guilds in memory.
import type { GuildTagRef } from "@hype/contracts/guilds";
import { GuildMemberModel, GuildModel, mongoose } from "@hype/db";

import { toTagRef } from "./dto";

type ObjectId = mongoose.Types.ObjectId;

async function tagsBy(
	field: "steamId" | "userId",
	ids: readonly string[]
): Promise<Map<string, GuildTagRef>> {
	const out = new Map<string, GuildTagRef>();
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
	const members = await GuildMemberModel.find({ [field]: { $in: values } })
		.select("guildId steamId userId")
		.lean<{ guildId: ObjectId; steamId?: string; userId: ObjectId }[]>();
	if (members.length === 0) {
		return out;
	}
	const guilds = await GuildModel.find({
		_id: { $in: [...new Set(members.map((m) => String(m.guildId)))] },
	})
		.select("tag color name")
		.lean<{ _id: ObjectId; color: string; name: string; tag: string }[]>();
	const byId = new Map(guilds.map((f) => [String(f._id), toTagRef(f)]));
	for (const m of members) {
		const ref = byId.get(String(m.guildId));
		const key = field === "userId" ? String(m.userId) : m.steamId;
		if (ref && key) {
			out.set(key, ref);
		}
	}
	return out;
}

/** Tags of the players with these SteamID64s (players in no guild are absent). */
export const guildTagsBySteamId = (steamIds: readonly string[]) =>
	tagsBy("steamId", steamIds);

/** Tags of the players with these user ids (players in no guild are absent). */
export const guildTagsByUserId = (userIds: readonly string[]) =>
	tagsBy("userId", userIds);

/** One player's tag, or null. */
export async function guildTagOfUser(
	userId: string | ObjectId
): Promise<GuildTagRef | null> {
	const map = await guildTagsByUserId([String(userId)]);
	return map.get(String(userId)) ?? null;
}

/**
 * Set `player.guild` on leaderboard rows (one lookup for the page). Rows
 * keep their order; players in no guild get `null`.
 */
export async function withGuildTags<
	T extends { player: { guild?: GuildTagRef | null; steamId: string } },
>(rows: T[]): Promise<T[]> {
	const tags = await guildTagsBySteamId(rows.map((r) => r.player.steamId));
	for (const row of rows) {
		row.player.guild = tags.get(row.player.steamId) ?? null;
	}
	return rows;
}
