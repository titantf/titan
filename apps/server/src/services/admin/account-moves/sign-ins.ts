// Who can sign in to the two accounts of a move (#246): every sign-in there
// is ends with it, and the ways to sign in besides Steam are listed for staff
// and removed when they ask for it (the old Steam account was stolen).
import type { AccountMoveSignIns } from "@hype/contracts/account-moves";
import {
	AccountModel,
	DeviceSessionModel,
	EmailAddressModel,
	GameMotdTokenModel,
	type mongoose,
	OauthAccessTokenModel,
	OauthClientModel,
	OauthConsentModel,
	ProfileModel,
	SessionModel,
	VerificationModel,
} from "@hype/db";

import { checkRolesOfDiscord } from "../../discord-bot/role-nudge";
import { forgetPlayerMedals } from "../../medals/player";
import { closeAppsOf } from "../../oauth-apps/apps";
import { dropDiscordRelays } from "../../support/relay-drop";
import { refreshGameTitles } from "../../titles/game-tag";
import { syncRoleTitlesSoon } from "../../titles/role-sync-soon";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** The two accounts by the ids a move does not change. */
export interface MovedPair {
	fromSteamId: string;
	shellUserId: Id;
	toSteamId: string;
	userId: Id;
}

/**
 * End every sign-in of both accounts, half-finished ones included. Runs in the
 * transaction of the move, and again after its commit and in the sweep: a
 * transaction does not see a session that another request wrote after it began.
 * Open live streams and push messages stop with their session. Sites the
 * player signed in to with Login with Titan lose their token, not the consent.
 */
export async function endSignIns(
	pair: MovedPair,
	session: Session | null = null
): Promise<void> {
	const { shellUserId, userId: player } = pair;
	const userId = { $in: [player, shellUserId] };
	const steamId = { $in: [pair.fromSteamId, pair.toSteamId] };
	const ids = `${String(player)}|${String(shellUserId)}`;
	const options = session ? { session } : {};
	// Codes before sessions: a code used in between has made its session by the
	// time the sessions go. A code names the user id in its value.
	await VerificationModel.deleteMany({ value: { $regex: ids } }, options);
	await GameMotdTokenModel.deleteMany(
		{ $or: [{ userId }, { steamId }] },
		options
	);
	await SessionModel.deleteMany({ userId }, options);
	await DeviceSessionModel.deleteMany({ userId }, options);
	await OauthAccessTokenModel.deleteMany({ userId }, options);
}

const otherLinks = (userId: Id) => ({
	providerId: { $ne: "steam" },
	userId,
});

/** What a move leaves alone: other ways in, and apps and sites that know them. */
export async function otherSignIns(userId: Id): Promise<AccountMoveSignIns> {
	const [email, rows, apps, sites] = await Promise.all([
		EmailAddressModel.findOne(
			{ userId, verifiedAt: { $type: "date" } },
			{ address: 1 }
		).lean<{ address?: string }>(),
		AccountModel.find(otherLinks(userId), {
			providerId: 1,
			username: 1,
		}).lean<{ providerId: string; username?: string | null }[]>(),
		OauthClientModel.find({ userId }, { name: 1 })
			.sort({ _id: 1 })
			.lean<{ name: string }[]>(),
		OauthConsentModel.distinct("clientId", { userId }),
	]);
	return {
		apps: apps.map((app) => app.name),
		email: email?.address ?? null,
		links: rows
			.map((row) => ({
				provider: row.providerId,
				username: row.username ?? null,
			}))
			.sort((a, b) => a.provider.localeCompare(b.provider)),
		sites: sites.length,
	};
}

/**
 * Whether one of them came back after a move removed them: a link, a
 * confirmation or a new app secret that was on its way at that moment, or the
 * player adding their own again.
 */
export async function otherSignInsSince(
	userId: Id,
	since: Date
): Promise<boolean> {
	const [{ email, links, sites }, app] = await Promise.all([
		otherSignIns(userId),
		OauthClientModel.exists({ updatedAt: { $gt: since }, userId }),
	]);
	return email !== null || links.length > 0 || sites > 0 || app !== null;
}

export interface RemovedLink {
	accountId: string;
	providerId: string;
}

/**
 * Take the email address, the linked accounts and the sites that may ask who
 * the player is off the account, and close the player's own apps.
 */
export async function removeOtherSignIns(
	userId: Id,
	now: Date,
	session: Session
): Promise<RemovedLink[]> {
	await EmailAddressModel.updateOne(
		{ userId },
		{ $set: { codeExpiresAt: null, codeHash: null, verifiedAt: null } },
		{ session }
	);
	await ProfileModel.updateOne(
		{ userId },
		{ $set: { contactEmail: "" } },
		{ session }
	);
	const links = await AccountModel.find(otherLinks(userId), {
		accountId: 1,
		providerId: 1,
	})
		.session(session)
		.lean<RemovedLink[]>();
	await AccountModel.deleteMany(otherLinks(userId), { session });
	// A staff answer that waits would reach whoever holds the removed account.
	await dropDiscordRelays(
		links
			.filter((link) => link.providerId === "discord")
			.map((link) => link.accountId),
		{ session }
	);
	await OauthConsentModel.deleteMany({ userId }, { session });
	await closeAppsOf(userId, now, session);
	return links;
}

/** What Settings > Connections does after an unlink, for the removed links. */
export async function afterLinksRemoved(
	userId: Id,
	steamId: string,
	links: readonly RemovedLink[]
): Promise<void> {
	const discord = links.find((link) => link.providerId === "discord");
	if (links.some((link) => link.providerId === "github")) {
		forgetPlayerMedals(String(userId));
		await refreshGameTitles([steamId]);
		syncRoleTitlesSoon(String(userId));
	}
	if (discord) {
		await checkRolesOfDiscord(discord.accountId);
	}
}
