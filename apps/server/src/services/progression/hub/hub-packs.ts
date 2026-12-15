// Challenge pack actions of the contracts hub: start (or resume) a pack and
// drop it, with the same rules as the challenges page
// (services/challenges/activation.ts: 60 active challenges at most,
// prerequisites, no packs behind an event code, progress kept on a drop).
import { DomainError } from "@hype/contracts/errors";
import { mongoose, ProfileModel } from "@hype/db";

import {
	type ActivationResult,
	acceptSet,
	disableSet,
} from "../../challenges/activation";

async function actorOf(userId: string) {
	const profile = await ProfileModel.findOne(
		{ userId: new mongoose.Types.ObjectId(userId) },
		{ steamId: 1, userId: 1 }
	).lean();
	if (!profile?.steamId) {
		throw new DomainError(404, "PROFILE_NOT_FOUND", "No game profile");
	}
	return { steamId: profile.steamId, userId: profile.userId };
}

export async function startPack(
	userId: string,
	setId: string
): Promise<ActivationResult> {
	return acceptSet(await actorOf(userId), setId);
}

export async function dropPack(
	userId: string,
	setId: string
): Promise<ActivationResult> {
	return disableSet(await actorOf(userId), setId);
}
