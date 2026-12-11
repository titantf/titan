// Mention autocomplete for the editor hotbar (legacy search_mentions.php was
// triggered at ≥ 3 characters by load_markdown.php).
import type { MentionSuggestion } from "@hype/contracts/forum";
import { ProfileModel } from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";

export type { MentionSuggestion } from "@hype/contracts/forum";

export const MENTION_MIN_LENGTH = 3;

export async function searchMentions(q: string): Promise<MentionSuggestion[]> {
	const term = q.trim().slice(0, 32);
	if (term.length < MENTION_MIN_LENGTH) {
		return [];
	}
	const re = new RegExp(`^${escapeRegex(term)}`, "iu");
	const profiles = await ProfileModel.find({
		$or: [{ name: re }, { username: re }],
	})
		.select({ avatar: 1, legacyId: 1, name: 1, steamId: 1, username: 1 })
		.sort({ lastSeenWebAt: -1 })
		.limit(10)
		.lean();
	return profiles.map((p) => ({
		avatar: p.avatar ?? "",
		name: p.name || p.username || p.steamId,
		steamId: p.steamId,
		token:
			p.username ||
			(typeof p.legacyId === "number" ? String(p.legacyId) : p.steamId),
	}));
}
