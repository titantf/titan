// Finding a TF2 player from what a person typed, and the titan.tf side of a
// Steam account: the name and avatar shown beside a found player, and the
// player's own privacy settings, which the equipped read honours.
//
// A SteamID64 or a /profiles/ link needs no lookup at all. A /id/ link asks
// Steam for the custom profile name (ISteamUser/ResolveVanityURL, through the
// one Steam module). Bare text is a titan.tf profile first (username, custom
// URL or any key hype's own profile resolver reads), then a Steam custom
// profile name.

import type {
	PlayerQueryRef,
	PlayerSource,
	ResolvedPlayer,
} from "@hype/contracts/tf2-steam";
import { parsePlayerQuery } from "@hype/contracts/tf2-steam";
import { ProfileModel } from "@hype/db";

import { resolveProfile } from "../../social/profiles";
import { invalidInput } from "../trading/errors";
import { unknownPlayer } from "./errors";
import type { SteamReader } from "./reader";

interface TitanProfile {
	avatar?: string;
	name?: string;
	settings?: { privateInventory?: boolean; privateProfile?: boolean } | null;
	userId: { toString: () => string };
	username?: string | null;
}

function titanProfile(steamId: string): Promise<TitanProfile | null> {
	return ProfileModel.findOne({ steamId })
		.select("avatar name username userId settings")
		.lean<TitanProfile>();
}

/** The name and avatar titan.tf shows for the account; a private profile shows them too. */
async function titanOf(steamId: string): Promise<ResolvedPlayer["titan"]> {
	const profile = await titanProfile(steamId);
	return profile
		? {
				avatar: profile.avatar ?? "",
				name: profile.name ?? "",
				username: profile.username || null,
			}
		: null;
}

/**
 * True when the player keeps their titan.tf profile or inventory private and
 * the viewer is someone else: their equipped items are then not shown here
 * either, whatever their Steam privacy says. A player with no titan.tf
 * account has made no such choice.
 */
export async function hiddenOnTitan(
	steamId: string,
	viewerId: string | null
): Promise<boolean> {
	const profile = await titanProfile(steamId);
	if (!profile || profile.userId.toString() === viewerId) {
		return false;
	}
	return Boolean(
		profile.settings?.privateProfile || profile.settings?.privateInventory
	);
}

async function found(
	steamId: string,
	source: PlayerSource
): Promise<ResolvedPlayer> {
	return { source, steamId, titan: await titanOf(steamId) };
}

async function byVanity(
	vanity: string,
	steam: SteamReader
): Promise<ResolvedPlayer> {
	const steamId = await steam.resolveVanity(vanity);
	if (!steamId) {
		throw unknownPlayer("No Steam profile has this name");
	}
	return found(steamId, "vanity");
}

async function byName(
	ref: Extract<PlayerQueryRef, { kind: "name" }>,
	steam: SteamReader
): Promise<ResolvedPlayer> {
	const titan = await resolveProfile(ref.name);
	if (titan) {
		return found(titan.steamId, "titan");
	}
	if (!ref.vanity) {
		throw unknownPlayer("No player has this name");
	}
	return byVanity(ref.vanity, steam);
}

/**
 * The player behind what a person typed. Throws 400 VALIDATION_ERROR for
 * text that is neither an id, a steamcommunity.com profile link nor a name,
 * 404 NOT_FOUND when nobody has it, or a Tf2SteamError from the lookup.
 */
export async function resolvePlayer(
	q: string,
	steam: SteamReader
): Promise<ResolvedPlayer> {
	const ref = parsePlayerQuery(q);
	if (!ref) {
		throw invalidInput(
			"Give a SteamID64, a steamcommunity.com profile link or a name",
			"q"
		);
	}
	switch (ref.kind) {
		case "steam-id":
			return await found(
				ref.steamId,
				ref.fromLink ? "profile-url" : "steam-id"
			);
		case "vanity":
			return await byVanity(ref.vanity, steam);
		default:
			return await byName(ref, steam);
	}
}
