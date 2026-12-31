// The "your account was deleted" notice (#205): once the deletion job has
// run, the player hears it went through, by email (their verified contact
// address, required mail) and by Discord DM (the linked Discord account,
// through the bot's DM relay). Both contacts are read and saved on the
// deletion row by the first run, before anything is erased: a run that
// stopped part-way and runs again would find them gone. The finished record
// clears them, the outbox row is removed once the mail is sent and the relay
// row goes after a week (TTL), so nothing keeps the contacts afterwards.
import { AccountDeletionModel, AccountModel, mongoose } from "@hype/db";

import { deliveryAddress } from "../../email/outbox";
import { queueEmail } from "../../email/queue";
import { queueDiscordNotice } from "../../support/relays";

export interface NoticeContacts {
	/** The linked Discord user id. */
	discordId: string | null;
	/** The verified contact email. */
	email: string | null;
}

export interface NoticeRow {
	_id: mongoose.Types.ObjectId;
	noticeDiscordId?: string | null;
	noticeEmail?: string | null;
	noticeSavedAt?: Date | null;
	userId?: mongoose.Types.ObjectId | null;
}

/** Where the account can still be reached: verified email, linked Discord. */
export async function contactsOf(userId: string): Promise<NoticeContacts> {
	const [email, discord] = await Promise.all([
		deliveryAddress(userId).catch(() => null),
		AccountModel.findOne({
			providerId: "discord",
			userId: new mongoose.Types.ObjectId(userId),
		})
			.select({ accountId: 1 })
			.lean<{ accountId?: string } | null>(),
	]);
	return {
		discordId: discord?.accountId ?? null,
		email: email?.ok ? email.address : null,
	};
}

/**
 * The contacts of a claimed run: the ones an earlier run saved, or read now
 * and saved on the row before the account is erased.
 */
export async function saveNoticeContacts(
	row: NoticeRow,
	now: Date
): Promise<NoticeContacts> {
	if (row.noticeSavedAt) {
		return {
			discordId: row.noticeDiscordId ?? null,
			email: row.noticeEmail ?? null,
		};
	}
	const contacts = row.userId
		? await contactsOf(String(row.userId))
		: { discordId: null, email: null };
	await AccountDeletionModel.updateOne(
		{ _id: row._id },
		{
			$set: {
				noticeDiscordId: contacts.discordId,
				noticeEmail: contacts.email,
				noticeSavedAt: now,
			},
		}
	);
	return contacts;
}

const formatDay = (date: Date) =>
	date.toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		timeZone: "UTC",
		year: "numeric",
	});

/** The Discord DM (plain text, no markdown). */
export const discordNoticeText = (deletedAt: Date) =>
	[
		`Your Titan account (titan.tf) was deleted on ${formatDay(deletedAt)} (UTC), as you asked.`,
		"Your profile, inventory, coins, trades, messages and settings are gone. Posts and items other players rely on stay, with your name removed. We keep payment and coin records, bans and the record of your welcome boost. We also keep a record that the deletion happened, for 5 years. That one holds no name or SteamID.",
		"Signing in with Steam again starts a new, empty account.",
	].join("\n\n");

export interface NoticeResult {
	discord: boolean;
	email: boolean;
}

/** Queue the notice of a finished deletion on every saved contact. */
export async function sendDeletionNotice(
	deletionId: string,
	userId: string,
	contacts: NoticeContacts,
	deletedAt: Date
): Promise<NoticeResult> {
	const [email, discord] = await Promise.all([
		contacts.email
			? queueEmail({
					data: { deletedAt: deletedAt.toISOString() },
					idempotencyKey: `account-deleted:${deletionId}`,
					kind: "account-deleted",
					to: contacts.email,
					userId,
				})
			: null,
		contacts.discordId
			? queueDiscordNotice(contacts.discordId, discordNoticeText(deletedAt))
			: false,
	]);
	return { discord, email: email?.status === "queued" };
}
