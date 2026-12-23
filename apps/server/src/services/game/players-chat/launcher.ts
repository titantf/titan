// Does a player use the Titan launcher (#45)? The launcher signs in with its
// own Better Auth session, whose user agent is "TitanDesktop/<version>"
// (apps/desktop state.rs), and signing out deletes that session. So a live one
// means the launcher is set up on that account. A launcher that is signed out,
// or not opened until its sign-in ran out, reads as false.
//
// With a live sign-in the answer also names the player's outdated content packs
// (#1442). A signed-out launcher can't report an update, so its last report may
// be wrong and is not used.
import { SessionModel, UserModel } from "@hype/db";
import type { PlayerLauncherResponse } from "@hype/game-contract";

import { outdatedPacksOf } from "../../core/launcher-packs";

const LAUNCHER_UA = /^TitanDesktop\//;

const NO_LAUNCHER: PlayerLauncherResponse = {
	launcher: false,
	outdatedPacks: null,
};

export async function playerLauncher(
	steamId: string,
	now = new Date()
): Promise<PlayerLauncherResponse> {
	const user = await UserModel.findOne({ steamId }, { _id: 1 }).lean();
	if (!user?._id) {
		return NO_LAUNCHER;
	}
	const session = await SessionModel.exists({
		expiresAt: { $gt: now },
		// A staff member looking at the account is not the player.
		impersonatedBy: null,
		userAgent: LAUNCHER_UA,
		userId: user._id,
	});
	if (session === null) {
		return NO_LAUNCHER;
	}
	return {
		launcher: true,
		outdatedPacks: await outdatedPacksOf(user._id, now),
	};
}
