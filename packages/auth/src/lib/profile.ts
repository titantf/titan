import { mongoose, ProfileModel } from "@hype/db";
import { mirrorSteamBan } from "@hype/db/lib/bans";

import type { SteamSignInEvent } from "../plugins/steam";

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
	if (summary?.avatarfull) {
		set.avatar = summary.avatarfull;
	}
	const setOnInsert: Record<string, unknown> = { joinedAt: new Date() };
	if (!set.name) {
		setOnInsert.name = user.name;
	}
	if (!set.avatar && user.image) {
		setOnInsert.avatar = user.image;
	}
	if (summary?.loccountrycode) {
		setOnInsert.country = summary.loccountrycode;
	}
	await ProfileModel.updateOne(
		{ steamId },
		{ $set: set, $setOnInsert: setOnInsert },
		{ upsert: true }
	);
}

/**
 * Every Steam sign-in, before the session is created: make sure the profile
 * exists, then copy an active ban of this SteamID64 onto the user. A ban can
 * be older than the account (an in-game ban of a player who never signed in,
 * an imported legacy ban); without the copy the Better Auth ban check would
 * not see it and the first sign-in would go through.
 */
export async function onSteamSignIn(event: SteamSignInEvent): Promise<void> {
	await ensureProfile(event);
	await mirrorSteamBan(event.user.id, event.steamId);
}
