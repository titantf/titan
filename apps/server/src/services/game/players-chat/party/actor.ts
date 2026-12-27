// The player behind a press in the game's party menu (titantf/titan#2202).
// The website has no session for a banned player, so a ban is checked here.
import { type mongoose, ProfileModel } from "@hype/db";

import { HttpError } from "../../../../lib/http";
import { getActiveBan } from "../../../core/bans";

export interface PartyActor {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

export const NOT_LINKED = "Sign in on titan.tf once to use parties.";
export const BANNED = "Banned players cannot use parties.";

/** The website account of a SteamID64; null: none yet. */
export async function partyActor(steamId: string): Promise<PartyActor | null> {
	const profile = await ProfileModel.findOne({ steamId })
		.select("userId")
		.lean<{ userId?: mongoose.Types.ObjectId | null } | null>();
	return profile?.userId ? { steamId, userId: profile.userId } : null;
}

export const isBanned = async (steamId: string): Promise<boolean> =>
	(await getActiveBan(steamId)) !== null;

/**
 * A rule of the website that said no, for the answer in game. Everything else
 * (a fault of ours) is thrown on.
 */
export function refusalOf(error: unknown): { code: string; message: string } {
	if (error instanceof HttpError && error.status < 500) {
		return { code: error.code, message: error.message };
	}
	throw error;
}
