import { ProfileModel } from "@hype/db";

import { socialNotFound } from "./errors";
import type { ProfileDocLean } from "./profiles";

/**
 * Who a profile is of and what they keep private: all that the parts of a
 * profile page need to know who may see them. The whole profile is about
 * 3 KB, and a page asks for a dozen of those parts.
 */
export async function loadProfileOwner(steamId: string) {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{
			"settings.privateInventory": 1,
			"settings.privateProfile": 1,
			userId: 1,
		}
	).lean<Pick<ProfileDocLean, "settings" | "userId">>();
	if (!profile) {
		throw socialNotFound("This profile does not exist.");
	}
	return profile;
}
