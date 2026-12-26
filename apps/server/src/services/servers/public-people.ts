// Players as everybody may see them on lists of who wants to play: private
// profiles are counted and never named (titantf/titan#1922, #2202).
import type { PartyPerson } from "@hype/contracts/party";
import { type mongoose, ProfileModel } from "@hype/db";

import type { UserCard } from "../core/user-cards";
import { canViewProfile } from "../social/profiles";

/** Who may be named to everybody: public profiles, in the order given. */
export async function publicOnly(
	ids: readonly mongoose.Types.ObjectId[]
): Promise<string[]> {
	const profiles = await ProfileModel.find({ userId: { $in: ids } })
		.select("settings userId")
		.lean();
	const open = new Set(
		profiles
			.filter((profile) => canViewProfile(profile, null))
			.map((profile) => String(profile.userId))
	);
	return ids.map(String).filter((id) => open.has(id));
}

/** The cards of these players as faces with a name, in the order given. */
export const peopleOf = (
	ids: readonly string[],
	cards: ReadonlyMap<string, UserCard>
): PartyPerson[] =>
	ids.flatMap((id) => {
		const card = cards.get(id);
		return card
			? {
					avatar: card.avatar,
					flair: card.flair,
					name: card.name,
					steamId: card.steamId,
				}
			: [];
	});
