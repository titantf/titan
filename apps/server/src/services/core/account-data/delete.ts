// The run of an account deletion (./requests.ts starts it 14 days after the
// player confirmed): it signs the player out everywhere, deletes or
// anonymises their rows per ./policy.ts, then removes the account itself
// (user, Steam and Discord links, profile, sessions). Payment records, bans
// and the other kept collections stay (CEO decision, 7 Dec 2026). Safe to run
// again: a retry finds nothing left to delete and finishes the rest.
import {
	AccountModel,
	ChatMessageModel,
	DeviceSessionModel,
	EventModel,
	GalleryImageModel,
	GallerySubmitBanModel,
	type mongoose,
	PetBreedingModel,
	ProfileModel,
	SessionModel,
	UserModel,
} from "@hype/db";

import { deleteChatLinesQuietly } from "../../chat/live/quiet-delete";
import { eraseWeddings } from "../../chat/weddings";
import { checkRolesOfDiscord } from "../../discord-bot/role-nudge";
import { eraseRsvps } from "../../events/rsvp";
import { leaveFactionForDeletion } from "../../factions/account-deletion";
import { eraseDesigns } from "../../flair/own-theme/pictures";
import { erasePieces } from "../../flair/pieces/pictures";
import { endRaidForDeletion } from "../../fortune/account-deletion";
import { eraseForumContent } from "../../forum/account-deletion";
import { eraseWaitingFiles } from "../../gallery/videos-upload";
import { refundBountiesOn } from "../../game/casino/bounty-refund";
import { leaveGuildForDeletion } from "../../guilds/account-deletion";
import { GIVEN_AWAY } from "../../inventory/item-gateway-steam";
import { playerLeavesStadiums } from "../../inventory/pets/stadium-exits";
import { eraseLiveTrades } from "../../market/live-trade-close";
import { eraseAppsOf } from "../../oauth-apps/apps";
import { eraseDrafts } from "../../social/draft-pictures";
import { leaveAllGroups } from "../../social/groups/leave";
import { dropDiscordRelays } from "../../support/relay-drop";
import { eraseAvatarPictures } from "../avatar-choice";
import { reopenReferralsOf } from "../referral-reopen";
import { NAME_TRACES } from "./name-traces";
import {
	accountPlans,
	type CollectionPlan,
	clearedValue,
	ownerFilter,
	type Subject,
} from "./policy";

/** Chat lines newer than this are deleted with a live event, so open chats drop them. */
export const LIVE_CHAT_DAYS = 7;
const CHAT_BATCH = 5000;
const DAY_MS = 86_400_000;

/** What a run did, by collection. */
export interface Tally {
	anonymised: Record<string, number>;
	deleted: Record<string, number>;
	/** Collections a step failed on; the account is not removed when one did. */
	failed: string[];
}

const bump = (counts: Record<string, number>, key: string, n: number) => {
	if (n > 0) {
		counts[key] = (counts[key] ?? 0) + n;
	}
};

const idIn = (userId: mongoose.Types.ObjectId) => ({
	$in: [userId, String(userId)],
});

/** Chat lines: recent ones with a live delete event, older ones quietly. */
async function deleteChat(
	filter: Record<string, unknown>,
	now: Date
): Promise<number> {
	const cut = new Date(now.getTime() - LIVE_CHAT_DAYS * DAY_MS);
	const recent = await ChatMessageModel.collection.deleteMany({
		$and: [filter, { createdAt: { $gte: cut } }],
	});
	let total = recent.deletedCount;
	const older = { $and: [filter, { createdAt: { $not: { $gte: cut } } }] };
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batches run one after another
		const ids = await ChatMessageModel.collection
			.find(older, { projection: { _id: 1 } })
			.limit(CHAT_BATCH)
			.map((doc) => doc._id)
			.toArray();
		if (ids.length === 0) {
			return total;
		}
		total += await deleteChatLinesQuietly({ _id: { $in: ids } });
	}
}

/** Delete or anonymise the rows the player owns in one collection. */
async function clearOwned(
	plan: CollectionPlan,
	subject: Subject,
	tally: Tally,
	now: Date
): Promise<void> {
	const filter = ownerFilter(plan, subject);
	if (!filter) {
		return;
	}
	const { collection } = plan.model;
	if (plan.mode === "delete") {
		// What they gave to a prize pool is not theirs any more (#6339).
		const own =
			plan.collection === "bank" ? { ...filter, $nor: [GIVEN_AWAY] } : filter;
		const n =
			plan.collection === "chat_messages"
				? await deleteChat(filter, now)
				: (await collection.deleteMany(own)).deletedCount;
		bump(tally.deleted, plan.collection, n);
		return;
	}
	const cleared = [...plan.ownerSteam, ...plan.nameFields];
	if (cleared.length === 0) {
		return;
	}
	const set = Object.fromEntries(
		cleared.map((path) => [path, clearedValue(plan, path)])
	);
	const { modifiedCount } = await collection.updateMany(filter, { $set: set });
	bump(tally.anonymised, plan.collection, modifiedCount);
}

/** Clear the player's SteamID where it names them as the other party. */
async function clearParty(
	plan: CollectionPlan,
	steamId: string,
	tally: Tally
): Promise<void> {
	const { collection } = plan.model;
	for (const path of plan.partySteam) {
		// biome-ignore lint/performance/noAwaitInLoops: a few paths per collection
		const { modifiedCount } = await collection.updateMany(
			{ [path]: steamId },
			{ $set: { [path]: clearedValue(plan, path) } }
		);
		bump(tally.anonymised, plan.collection, modifiedCount);
	}
	for (const path of plan.nestedSteam) {
		const [array, leaf] = path.split(".");
		// biome-ignore lint/performance/noAwaitInLoops: a few paths per collection
		const { modifiedCount } = await collection.updateMany(
			{ [path]: steamId },
			{ $set: { [`${array}.$[hit].${leaf}`]: "" } },
			{ arrayFilters: [{ [`hit.${leaf}`]: steamId }] }
		);
		bump(tally.anonymised, plan.collection, modifiedCount);
	}
}

/**
 * A screenshot of theirs on the We Are Titan wall stays, without their name
 * (the credit is one subdocument, which the plans do not walk).
 */
async function clearWallCredit(
	userId: mongoose.Types.ObjectId,
	tally: Tally
): Promise<void> {
	const { modifiedCount } = await GalleryImageModel.collection.updateMany(
		{ "credit.userId": idIn(userId) },
		{ $unset: { credit: 1 } }
	);
	bump(tally.anonymised, "gallery_images", modifiedCount);
}

/**
 * A stop on sending in screenshots stays, and is found again by the SteamID
 * (@hype/db/lib/kept-bans). Rows from before that field get it here.
 */
async function keepSubmitBan(
	{ steamId, userId }: Subject,
	tally: Tally
): Promise<void> {
	if (!steamId) {
		return;
	}
	try {
		await GallerySubmitBanModel.collection.updateMany(
			{ userId: idIn(userId) },
			{ $set: { steamId } }
		);
	} catch {
		tally.failed.push("gallery_submit_bans");
	}
}

/** Take the player off the events they co-host; those belong to their host. */
async function leaveCoHosted(
	userId: mongoose.Types.ObjectId,
	tally: Tally
): Promise<void> {
	const { modifiedCount } = await EventModel.updateMany(
		{ coHostIds: userId },
		{ $pull: { coHostIds: userId } },
		{ timestamps: false }
	);
	bump(tally.anonymised, "events", modifiedCount);
}

/** Take their name and SteamID off what stays with others (./name-traces.ts). */
async function clearNameTraces(subject: Subject, tally: Tally): Promise<void> {
	for (const [collection, clear] of NAME_TRACES) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one collection at a time keeps the load low
			bump(tally.anonymised, collection, await clear(subject));
		} catch {
			tally.failed.push(collection);
		}
	}
}

/** An egg that still grows goes with its player; hatched litters stay (#3228). */
async function eraseGrowingEggs(
	userId: mongoose.Types.ObjectId,
	tally: Tally
): Promise<void> {
	const { deletedCount } = await PetBreedingModel.collection.deleteMany({
		state: "growing",
		userId: idIn(userId),
	});
	bump(tally.deleted, "pet_breedings", deletedCount);
}

/**
 * End their marriage and drop the proposals from and to them. The plans would
 * only empty their side of the couple: the partner stays married to nobody,
 * and a second row with an empty side breaks the unique index.
 */
async function endWeddings(subject: Subject, tally: Tally): Promise<void> {
	if (!subject.steamId) {
		return;
	}
	try {
		const { marriages, proposals } = await eraseWeddings(subject.steamId);
		bump(tally.deleted, "marriages", marriages);
		bump(tally.deleted, "marriage_proposals", proposals);
	} catch {
		tally.failed.push("marriages");
	}
}

/** Pay back the open bounties on them: nobody can collect those any more. */
async function endBounties(subject: Subject, tally: Tally): Promise<void> {
	try {
		bump(tally.deleted, "game_bounties", await refundBountiesOn(subject));
	} catch {
		tally.failed.push("game_bounties");
	}
}

/** The players they invited who still wait for the reward can name another (#5713). */
async function reopenReferrals(
	subject: Subject,
	now: Date,
	tally: Tally
): Promise<void> {
	try {
		bump(tally.anonymised, "referrals", await reopenReferralsOf(subject, now));
	} catch {
		tally.failed.push("referrals");
	}
}

/** Before the plans: their open Fort Fortune raid holds coins of another player (#6158). */
async function endRaid(userId: mongoose.Types.ObjectId, tally: Tally) {
	try {
		await endRaidForDeletion(userId);
	} catch {
		tally.failed.push("fortune_boards");
	}
}

/** Sign the player out everywhere: site sessions and app/device sessions. */
async function signOutEverywhere(userId: mongoose.Types.ObjectId) {
	await Promise.all([
		SessionModel.collection.deleteMany({ userId: idIn(userId) }),
		DeviceSessionModel.collection.deleteMany({ userId: idIn(userId) }),
	]);
}

/** The Discord accounts linked to this one; none when that cannot be read. */
async function linkedDiscords(
	userId: mongoose.Types.ObjectId
): Promise<string[]> {
	try {
		return await AccountModel.collection
			.find(
				{ providerId: "discord", userId: idIn(userId) },
				{ projection: { accountId: 1 } }
			)
			.map((link) => String(link.accountId))
			.toArray();
	} catch {
		return [];
	}
}

/**
 * The bot takes the community roles back on its next round, as after an unlink
 * (#4178), and what waits to be sent there is dropped. Never rejects: the
 * check every 6 hours catches a missed role.
 */
async function leaveDiscord(discordIds: readonly string[]): Promise<void> {
	await Promise.allSettled([
		dropDiscordRelays(discordIds),
		...discordIds.map(checkRolesOfDiscord),
	]);
}

/**
 * Leave the guild, the faction, every group and every pet stadium (#3613).
 * The plans only see rows: a guild and a faction count their members, a group
 * needs a new owner, and a stadium without pets is free.
 */
async function leaveTogether(userId: mongoose.Types.ObjectId, tally: Tally) {
	try {
		await leaveGuildForDeletion(userId);
	} catch {
		tally.failed.push("guild_members");
	}
	try {
		await leaveFactionForDeletion(userId);
	} catch {
		tally.failed.push("faction_members");
	}
	try {
		await leaveAllGroups(userId);
	} catch {
		tally.failed.push("group_chat_members");
	}
	try {
		await playerLeavesStadiums(userId);
	} catch {
		tally.failed.push("pet_stadiums");
	}
}

/** Before the plans: what others share with their apps names only the app. */
async function eraseApps(userId: mongoose.Types.ObjectId, tally: Tally) {
	try {
		bump(tally.deleted, "oauthClient", await eraseAppsOf(userId));
	} catch {
		tally.failed.push("oauthClient");
	}
}

/** Before the plans: these rows name the files that go with them. */
async function eraseFiles(userId: mongoose.Types.ObjectId, tally: Tally) {
	const steps = [
		["theme_designs", eraseDesigns],
		["look_pieces", erasePieces],
		// The drafts say which pictures were never posted.
		["social_post_drafts", eraseDrafts],
		// The private files that wait for staff.
		["gallery_video_uploads", eraseWaitingFiles],
	] as const;
	for (const [collection, erase] of steps) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one collection at a time keeps the load low
			bump(tally.deleted, collection, await erase(userId));
		} catch {
			tally.failed.push(collection);
		}
	}
}

/**
 * Erase the account of `subject`: every planned collection, then the account
 * itself. When a step on the player's own rows fails, the account is left in
 * place (still signed out) and `failed` names the collections, so a retry can
 * finish; a failure on rows that only name them as the other party is listed
 * but does not stop the run.
 */
export async function eraseAccount(
	subject: Subject,
	now = new Date(),
	plans: CollectionPlan[] = accountPlans()
): Promise<Tally> {
	await signOutEverywhere(subject.userId);
	const tally: Tally = { anonymised: {}, deleted: {}, failed: [] };
	const active = plans.filter(
		(p) => p.mode === "delete" || p.mode === "anonymise"
	);
	await eraseFiles(subject.userId, tally);
	try {
		// Before the profile goes: it names the pictures of their avatar.
		await eraseAvatarPictures(subject.userId);
	} catch {
		tally.failed.push("profiles");
	}
	await leaveTogether(subject.userId, tally);
	await keepSubmitBan(subject, tally);
	try {
		await eraseGrowingEggs(subject.userId, tally);
	} catch {
		tally.failed.push("pet_breedings");
	}
	try {
		// The plans do not walk the lines written at a trade table.
		const tables = await eraseLiveTrades(subject.userId, now);
		bump(tally.anonymised, "live_trades", tables);
	} catch {
		tally.failed.push("live_trades");
	}
	await reopenReferrals(subject, now, tally);
	try {
		// Before the plans: every event counts its answers (#6099).
		const rsvps = await eraseRsvps(subject.userId);
		bump(tally.deleted, "event_registrations", rsvps);
	} catch {
		tally.failed.push("event_registrations");
	}
	await eraseForumContent(subject.userId, tally);
	await eraseApps(subject.userId, tally);
	await endRaid(subject.userId, tally);
	// Rows that stay for the retry: what a guild, a faction, an event or a forum
	// thread still counts, referrals whose new player was not told, apps other
	// players still share with, and a raid with coins of another player.
	const kept = [
		"event_registrations",
		"faction_members",
		"forum_comments",
		"fortune_boards",
		"guild_members",
		"oauthClient",
		"referrals",
	].filter((name) => tally.failed.includes(name));
	for (const plan of active.filter((p) => !kept.includes(p.collection))) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one collection at a time keeps the load low
			await clearOwned(plan, subject, tally, now);
		} catch {
			tally.failed.push(plan.collection);
		}
	}
	try {
		await clearWallCredit(subject.userId, tally);
	} catch {
		tally.failed.push("gallery_images");
	}
	try {
		await leaveCoHosted(subject.userId, tally);
	} catch {
		tally.failed.push("events");
	}
	await clearNameTraces(subject, tally);
	await endWeddings(subject, tally);
	await endBounties(subject, tally);
	const ownedFailed = tally.failed.length > 0;
	// The retry finds what is left of these by the SteamID.
	const waiting = ["game_bounties", "marriages"].filter((name) =>
		tally.failed.includes(name)
	);
	if (subject.steamId) {
		for (const plan of active.filter((p) => !waiting.includes(p.collection))) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one collection at a time keeps the load low
				await clearParty(plan, subject.steamId, tally);
			} catch {
				tally.failed.push(`${plan.collection} (other party)`);
			}
		}
	}
	if (ownedFailed) {
		return tally;
	}
	// Read before the links go; the bot looks once they are gone.
	const discordIds = await linkedDiscords(subject.userId);
	const [accounts, profiles, users] = await Promise.all([
		AccountModel.collection.deleteMany({ userId: idIn(subject.userId) }),
		ProfileModel.collection.deleteMany({ userId: idIn(subject.userId) }),
		UserModel.collection.deleteOne({ _id: subject.userId }),
	]);
	bump(tally.deleted, "account", accounts.deletedCount);
	bump(tally.deleted, "profiles", profiles.deletedCount);
	bump(tally.deleted, "user", users.deletedCount);
	await signOutEverywhere(subject.userId);
	await leaveDiscord(discordIds);
	return tally;
}

/** True when a step on the player's own rows failed (the account is still there). */
export const ownedStepFailed = (tally: Tally) =>
	tally.failed.some((name) => !name.endsWith("(other party)"));
