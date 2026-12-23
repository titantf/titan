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
	type mongoose,
	ProfileModel,
	SessionModel,
	UserModel,
} from "@hype/db";

import { deleteChatLinesQuietly } from "../../chat/live/quiet-delete";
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
		const n =
			plan.collection === "chat_messages"
				? await deleteChat(filter, now)
				: (await collection.deleteMany(filter)).deletedCount;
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

/** Sign the player out everywhere: site sessions and app/device sessions. */
async function signOutEverywhere(userId: mongoose.Types.ObjectId) {
	await Promise.all([
		SessionModel.collection.deleteMany({ userId: idIn(userId) }),
		DeviceSessionModel.collection.deleteMany({ userId: idIn(userId) }),
	]);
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
	for (const plan of active) {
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
	const ownedFailed = tally.failed.length > 0;
	if (subject.steamId) {
		for (const plan of active) {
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
	const [accounts, profiles, users] = await Promise.all([
		AccountModel.collection.deleteMany({ userId: idIn(subject.userId) }),
		ProfileModel.collection.deleteMany({ userId: idIn(subject.userId) }),
		UserModel.collection.deleteOne({ _id: subject.userId }),
	]);
	bump(tally.deleted, "account", accounts.deletedCount);
	bump(tally.deleted, "profiles", profiles.deletedCount);
	bump(tally.deleted, "user", users.deletedCount);
	await signOutEverywhere(subject.userId);
	return tally;
}

/** True when a step on the player's own rows failed (the account is still there). */
export const ownedStepFailed = (tally: Tally) =>
	tally.failed.some((name) => !name.endsWith("(other party)"));
