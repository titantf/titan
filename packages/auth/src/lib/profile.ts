import { mongoose, ProfileModel } from "@hype/db";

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
