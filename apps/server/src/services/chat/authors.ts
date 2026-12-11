// Resolve display info (name, avatar, level, badge) for steamIds.
import type { ChatAuthor } from "@hype/contracts/chat";
import { loadUserCards } from "../core/user-cards";
import { badgeFor, levelBucket } from "./format";

export type { ChatAuthor } from "@hype/contracts/chat";

const HEX_COLOR_RE = /^[0-9a-f]{3,8}$/iu;

const unknownAuthor = (steamId: string): ChatAuthor => ({
	avatar: "",
	badge: null,
	level: 1,
	levelBucket: 0,
	name: "Unknown",
	nameColor: "",
	steamId,
	userId: null,
});

/** steamId → author, for every id given (unknown players get a placeholder). */
export async function loadAuthors(
	steamIds: Iterable<string>
): Promise<Map<string, ChatAuthor>> {
	const ids = [...new Set(steamIds)];
	const cards = await loadUserCards(ids, { by: "steamId" });
	const result = new Map<string, ChatAuthor>();
	const now = new Date();
	for (const id of ids) {
		const card = cards.get(id);
		if (!card) {
			result.set(id, unknownAuthor(id));
			continue;
		}
		const nameColor = card.nameColor.replace("#", "");
		result.set(id, {
			avatar: card.avatar,
			badge: badgeFor({
				now,
				plusUntil: card.plusUntil,
				role: card.roleRaw,
				steamId: card.steamId,
			}),
			birthday: card.birthday,
			flair: card.flair,
			level: card.level,
			levelBucket: levelBucket(card.level),
			name: card.name,
			nameColor: HEX_COLOR_RE.test(nameColor) ? nameColor : "",
			steamId: card.steamId,
			tags: card.tags,
			title: card.title,
			userId: card.userId,
		});
	}
	return result;
}
