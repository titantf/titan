import type { PlayerCard } from "@hype/contracts/coinflip";
import type { mongoose } from "@hype/db";
import { loadProfileCards } from "../core/user-cards";

/** Public player card used in every coinflip / jackpot response. */
export type { PlayerCard } from "@hype/contracts/coinflip";

export async function playerCards(
	userIds: (mongoose.Types.ObjectId | string | null | undefined)[]
): Promise<Map<string, PlayerCard>> {
	const cards = await loadProfileCards(userIds);
	return new Map(
		[...cards].map(([id, p]) => [
			id,
			{
				avatar: p.avatar,
				name: p.name,
				nameColor: p.nameColor,
				steamId: p.steamId,
				userId: id,
			},
		])
	);
}

/** Card for a user id, with a fallback when the profile is missing. */
export const cardFor = (
	cards: Map<string, PlayerCard>,
	userId: mongoose.Types.ObjectId | string | null | undefined,
	steamId = ""
): PlayerCard | null => {
	if (!userId) {
		return null;
	}
	return (
		cards.get(String(userId)) ?? {
			avatar: "",
			name: "Unknown player",
			nameColor: "",
			steamId,
			userId: String(userId),
		}
	);
};
