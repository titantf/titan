// `ensureGamePlayer` (ARCHITECTURE.md §11.4): every steamId-bearing handler
// gets a non-null `userId`/`profile`. Runs as a PRE-STEP before the event
// transaction because Better Auth's internal adapter is not covered by the
// ambient session; it is idempotent (unique email/steamId), so a retry is
// harmless.
import { mongoose, ProfileModel, UserModel } from "@hype/db";
import { returnKeptBans } from "@hype/db/lib/kept-bans";
import { isIndividualSteamId64 } from "@hype/game-contract";

import { releaseBudget, reserveBudget } from "./budgets";
import { GameRejection, isDuplicateKey } from "./errors";
import type { GameProfile, GameServerCtx, ObjectId } from "./types";

export const steamEmail = (steamId: string) => `${steamId}@steam.invalid`;

type CreateUser = (input: {
	email: string;
	name: string;
	steamId: string;
}) => Promise<{ id: string }>;

/** Default: Better Auth's internal adapter, same shape as the Steam plugin. */
const betterAuthCreateUser: CreateUser = async (input) => {
	const { auth } = await import("../../../services");
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: input.email,
			emailVerified: false,
			image: null,
			name: input.name,
			steamId: input.steamId,
		},
		{ method: "steam" }
	);
	return { id: String(user.id) };
};

const createUser: CreateUser = betterAuthCreateUser;

async function findUserId(steamId: string): Promise<ObjectId | null> {
	const user = await UserModel.findOne({
		$or: [{ steamId }, { email: steamEmail(steamId) }],
	})
		.select("_id")
		.lean();
	return user ? (user._id as ObjectId) : null;
}

export function findGameProfile(steamId: string): Promise<GameProfile | null> {
	return ProfileModel.findOne({ steamId }).lean<GameProfile>();
}

/**
 * Find or create the User + Profile of a SteamID64 seen in game.
 * Counts new users against the server's `newUsers` budget (§9.3 item 8).
 */
export async function ensureGamePlayer(
	server: GameServerCtx,
	steamId: string,
	name: string,
	now = new Date()
): Promise<{ profile: GameProfile; userId: ObjectId }> {
	if (!isIndividualSteamId64(steamId)) {
		throw new GameRejection("INVALID_STEAMID", "Not an individual SteamID64");
	}
	const existing = await findGameProfile(steamId);
	if (existing?.userId) {
		return { profile: existing, userId: existing.userId as ObjectId };
	}
	let userId = await findUserId(steamId);
	if (!userId) {
		// One more user must fit (a limit of 0 forbids new users); reserved
		// atomically so concurrent groups of a batch can not overshoot.
		await reserveBudget(server, "newUsers", 1, now);
		try {
			const created = await createUser({
				email: steamEmail(steamId),
				name: name || `Steam ${steamId}`,
				steamId,
			});
			userId = new mongoose.Types.ObjectId(created.id);
		} catch (error) {
			await releaseBudget(server._id, "newUsers", 1, now);
			if (!isDuplicateKey(error)) {
				throw error;
			}
			userId = await findUserId(steamId);
			if (!userId) {
				throw error;
			}
		}
		// A player who deleted their account may come back in game first.
		await returnKeptBans(userId, steamId);
	}
	const setOnInsert: Record<string, unknown> = { joinedAt: now };
	if (name) {
		setOnInsert.name = name;
	}
	try {
		await ProfileModel.updateOne(
			{ steamId },
			{ $set: { userId }, $setOnInsert: setOnInsert },
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKey(error)) {
			throw error;
		}
	}
	const profile = await findGameProfile(steamId);
	if (!profile) {
		throw new Error(`ensureGamePlayer: profile for ${steamId} not found`);
	}
	return { profile, userId: profile.userId as ObjectId };
}
