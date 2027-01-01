// "Look at this member's Discord roles on the next round": called when
// something a role follows changed (Titan+ started, renewed, was cut short or
// ended; a Discord link was made or removed; sharing changed; the profile was
// made private or public; a ban started or ended) or the member joined the
// server, where they could have no roles before. The bot asks once a minute
// (apps/discord-bot/src/community.ts), so the change shows in Discord within a
// minute or two. The 6-hourly check and the check at the end of Titan+
// (role-sync.ts) catch anything a nudge missed.
//
// Kept apart from role-sync.ts so that commerce and auth code can call it
// without loading the season and level code the role rules need.
import { AccountModel, DiscordRoleStateModel, type mongoose } from "@hype/db";
import { ambientSession } from "@hype/db/lib/tx";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";

/** The role sync is set up in the API (DISCORD_ROLE_RULES). */
export const rolesOn = (): boolean => Boolean(ENV.DISCORD_ROLE_RULES?.trim());

/** The `nextAt` of a member something changed for: first in line. */
export const NUDGED = new Date(0);

/**
 * Makes this Discord member due now. The row is made when missing, so an
 * unlinked member is still looked at once and loses the managed roles.
 */
export async function checkRolesSoon(discordId: string): Promise<void> {
	await DiscordRoleStateModel.updateOne(
		{ discordId },
		{ $set: { nextAt: NUDGED } },
		{ upsert: true }
	);
}

/**
 * The same for someone who just joined the server. Only a member who has a row
 * is due: one who may get roles and has none is found by the next round
 * anyway, and most who join never linked.
 */
export async function checkRolesOfJoined(discordId: string): Promise<void> {
	await DiscordRoleStateModel.updateOne(
		{ discordId },
		{ $set: { nextAt: NUDGED } }
	);
}

/** checkRolesSoon while the role sync is set up: after a website unlink. */
export async function checkRolesOfDiscord(discordId: string): Promise<void> {
	if (rolesOn()) {
		await checkRolesSoon(discordId);
	}
}

/**
 * The same for a website user, by their linked Discord account. Never
 * rejects: a failure is a warning, and the 6-hourly check catches it.
 */
export async function checkRolesOfUserNow(
	userId: string | mongoose.Types.ObjectId
): Promise<void> {
	if (!rolesOn()) {
		return;
	}
	try {
		const link = await AccountModel.findOne(
			{ providerId: "discord", userId },
			{ accountId: 1 }
		).lean<{ accountId?: string }>();
		if (link?.accountId) {
			await checkRolesSoon(link.accountId);
		}
	} catch (error) {
		// Never the ids: the request log must not name a member.
		logEvent("warn", {
			action: "discord.roles.nudge",
			message: error instanceof Error ? error.message : "failed",
		});
	}
}

/**
 * checkRolesOfUserNow in the background, for Titan+ and ban writes: the caller
 * does not wait for it. Inside a transaction (`session` or the ambient one) it
 * waits until the session ends, so the bot never looks before the commit. A
 * nudge too many (a transaction that rolls back) only costs one look.
 */
export function checkRolesOfUser(
	userId: string | mongoose.Types.ObjectId,
	session?: mongoose.ClientSession | null
): void {
	const tx = session?.inTransaction() ? session : ambientSession();
	if (tx) {
		tx.once("ended", () => checkRolesOfUser(userId));
		return;
	}
	checkRolesOfUserNow(userId).catch(() => undefined);
}
