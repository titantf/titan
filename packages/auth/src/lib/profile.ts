import { mongoose, ProfileModel, UserModel } from "@hype/db";
import { mirrorSteamBan } from "@hype/db/lib/bans";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { returnKeptBans } from "@hype/db/lib/kept-bans";

import type { SteamSignInEvent } from "../plugins/steam";
import { refuseMovedAccount } from "./moved-account";

/**
 * Ensure the Profile for a Steam user exists and mirrors the Steam persona.
 * Keyed by steamId so profiles imported from the legacy DB (before the user
 * ever signed in) get attached to the new Better Auth user.
 */
export async function ensureProfile({
	user,
	steamId,
	summary,
}: SteamSignInEvent): Promise<void> {
	const userId = new mongoose.Types.ObjectId(user.id);
	const set: Record<string, unknown> = { userId };
	if (summary?.personaname) {
		set.name = summary.personaname;
	}
	// A player who chose another avatar in the Loadout (#434) keeps it: the
	// Steam picture waits in `steamAvatar`, and the account's image, which the
	// Steam callback just set to Steam's, goes back to the chosen one.
	const chosen = await ProfileModel.findOne({
		avatarChoice: { $exists: true },
		"avatarChoice.kind": { $ne: "steam" },
		steamId,
	})
		.select({ avatar: 1 })
		.lean<{ avatar?: string }>();
	if (summary?.avatarfull) {
		set.steamAvatar = summary.avatarfull;
		if (!chosen) {
			set.avatar = summary.avatarfull;
		}
	}
	if (chosen?.avatar && user.image !== chosen.avatar) {
		await UserModel.updateOne(
			{ _id: userId },
			{ $set: { image: chosen.avatar } }
		);
	}
	const setOnInsert: Record<string, unknown> = { joinedAt: new Date() };
	if (!set.name) {
		setOnInsert.name = user.name;
	}
	if (!(set.avatar || chosen) && user.image) {
		setOnInsert.avatar = user.image;
	}
	if (summary?.loccountrycode) {
		setOnInsert.country = summary.loccountrycode;
	}
	const save = () =>
		ProfileModel.updateOne(
			{ steamId },
			{ $set: set, $setOnInsert: setOnInsert },
			{ upsert: true }
		);
	try {
		await save();
	} catch (error) {
		// Another sign-in or a first join made the profile at this moment.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		await save();
	}
}

/**
 * Every Steam sign-in, before the session is created: make sure the profile
 * exists, then copy an active ban of this SteamID64 onto the user. A ban can
 * be older than the account (an in-game ban of a player who never signed in,
 * an imported legacy ban); without the copy the Better Auth ban check would
 * not see it and the first sign-in would go through. An account a player was
 * moved away from (#246) is refused before any of it. The other bans of a
 * player who deleted their account and came back count for the new one.
 */
export async function onSteamSignIn(event: SteamSignInEvent): Promise<void> {
	await refuseMovedAccount(event.user.id);
	await ensureProfile(event);
	await mirrorSteamBan(event.user.id, event.steamId);
	await returnKeptBans(event.user.id, event.steamId);
}
