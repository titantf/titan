// Workshop submissions — writes (legacy external/events/src/html/workshop*.php):
// create (needs 10 gems, not charged), edit + changelog, rating, moderation.
// Reads live in ./submission-queries, pure rules in ./submission-rules.
import { normalizeItemDescription } from "@hype/contracts/item-description";
import { WORKSHOP_MISSION_ERROR_CODES } from "@hype/contracts/workshop";
import type { DesignInput } from "@hype/contracts/workshop-designs";
import {
	ProfileModel,
	type ReviewResult,
	WorkshopChangelogModel,
	WorkshopImageModel,
	WorkshopStatModel,
	WorkshopSubmissionModel,
	type WorkshopType,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	type Actor,
	type ClientSession,
	forbiddenError,
	isModerator,
	normalizeTags,
	notifyUser,
	toObjectId,
	WorkshopError,
} from "./common";
import {
	planEditedDesign,
	planNewDesign,
	saveDesign,
	withDesign,
} from "./designer";
import { missionEdit, missionOf } from "./mission-rules";
import { requestRemoval } from "./publish/request";
import { canEditSubmission, findVisibleSubmission } from "./submission-queries";
import {
	deriveItemFunction,
	ratingSummary,
	SUBMISSION_GEMS_REQUIRED,
} from "./submission-rules";
import {
	grantWorkshopTickets,
	reverseWorkshopTickets,
} from "./submission-tickets";
import { setSubmissionVote } from "./submission-votes";

/* --------------------------------- writes --------------------------------- */

export interface SubmissionInput {
	chatdyeColor?: string;
	creator: boolean;
	description: string;
	/** Made in the Item Designer (./designer): decides the item fields. */
	designer?: DesignInput;
	file: string;
	itemDescription: string;
	itemImage: string;
	itemName: string;
	/** Suggested shop price in cents. */
	itemPrice: number;
	itemRarity: string;
	itemType: string;
	mapTypes: string[];
	missionTypes: string[];
	namedyeBlu?: string;
	namedyeRed?: string;
	nametagColor?: string;
	screenshots: { description: string; title: string; url: string }[];
	source: string;
	tags: string[];
	thumbnail: string;
	title: string;
	type: WorkshopType;
	weaponClass: string[];
	weaponDescription: string;
	weaponImage: string;
	weaponName: string;
	weaponRarity: string;
	weaponSlot: string;
	weaponStats: { description: string; type: string }[];
}

/** The stored fields of a submission (pure; exported for tests). */
export function fieldsOf(input: SubmissionInput) {
	const isItem = input.type === "Item";
	const isWeapon = input.type === "Weapon";
	return {
		author: input.creator,
		description: input.description,
		file: input.file,
		// The shop text: LF line breaks once, as the store item keeps it (#1257).
		itemDescription: isItem
			? normalizeItemDescription(input.itemDescription)
			: "",
		itemFunction: isItem ? deriveItemFunction(input.itemType, input) : "",
		itemImage: isItem ? input.itemImage : "",
		itemName: isItem ? input.itemName : "",
		itemPrice: isItem ? input.itemPrice : 0,
		itemRarity: isItem ? input.itemRarity : "",
		itemType: isItem ? input.itemType : "",
		mapTypes: input.type === "Map" ? input.mapTypes : [],
		missionTypes: input.type === "Mission" ? input.missionTypes : [],
		source: input.source,
		tags: normalizeTags(input.tags),
		thumbnail: input.thumbnail,
		title: input.title.trim(),
		type: input.type,
		weaponClass: isWeapon ? input.weaponClass : [],
		weaponDescription: isWeapon ? input.weaponDescription : "",
		weaponImage: isWeapon ? input.weaponImage : "",
		weaponName: isWeapon ? input.weaponName : "",
		weaponRarity: isWeapon ? input.weaponRarity : "",
		weaponSlot: isWeapon ? input.weaponSlot : "",
	};
}

/** Missions come from the Mission Maker, which sends a saved one (#1531). */
const pickAMissionError = () =>
	new WorkshopError(
		422,
		WORKSHOP_MISSION_ERROR_CODES.pickAMission,
		"Pick one of your saved missions to send in"
	);

/** POST /submissions — needs ≥ 10 gems (not charged, as in legacy). */
export async function createSubmission(actor: Actor, input: SubmissionInput) {
	if (input.type === "Mission") {
		throw pickAMissionError();
	}
	const userId = toObjectId(actor.id);
	const profile = await ProfileModel.findOne({ userId }, { gems: 1 }).lean();
	if ((profile?.gems ?? 0) < SUBMISSION_GEMS_REQUIRED) {
		throw new WorkshopError(
			403,
			"NOT_ENOUGH_GEMS",
			`You need ${SUBMISSION_GEMS_REQUIRED} gems to submit a workshop item`
		);
	}
	if (!input.title.trim()) {
		throw new WorkshopError(422, "MISSING_FIELDS", "A title is required");
	}
	const design = await planNewDesign(actor, input);
	const fields = withDesign(fieldsOf(input), design);
	const id = await withTransaction(async (session) => {
		const [doc] = await WorkshopSubmissionModel.create(
			[{ ...fields, steamId: actor.steamId ?? undefined, userId }],
			{ session }
		);
		if (!doc) {
			throw new Error("insert failed");
		}
		if (input.screenshots.length) {
			await WorkshopImageModel.insertMany(
				input.screenshots.map((s, position) => ({
					...s,
					position,
					workshopId: doc._id,
				})),
				{ session }
			);
		}
		if (input.type === "Weapon" && input.weaponStats.length) {
			await WorkshopStatModel.insertMany(
				input.weaponStats.map((s, position) => ({
					...s,
					position,
					workshopId: doc._id,
				})),
				{ session }
			);
		}
		await WorkshopChangelogModel.create(
			[
				{
					description: "This is the beginning of the workshop submission.",
					steamId: actor.steamId ?? undefined,
					title: "Submission Created",
					userId,
					workshopId: doc._id,
				},
			],
			{ session }
		);
		await saveDesign(session, actor, doc._id, design);
		return doc._id;
	});
	return { id: String(id) };
}

/**
 * PATCH /submissions/:id — owner or moderator. Replaces fields, screenshots
 * and stats, and appends a changelog entry (legacy linked to a missing
 * /workshop/edit page; changelogs were only ever "Submission Created"). Of a
 * mission only title, description, pictures and tags change here.
 */
export async function updateSubmission(
	actor: Actor,
	id: string,
	input: SubmissionInput,
	changelog: { description: string; title: string }
) {
	const doc = await findVisibleSubmission(id, actor);
	if (!canEditSubmission(doc, actor)) {
		throw forbiddenError();
	}
	const mission = doc.type === "Mission";
	if (input.type === "Mission" && !mission) {
		throw pickAMissionError();
	}
	// A designed item keeps its design: the form edits everything around it.
	const design = mission ? null : await planEditedDesign(doc._id, input);
	await withTransaction(async (session) => {
		await WorkshopSubmissionModel.updateOne(
			{ _id: doc._id },
			{
				$set: mission
					? missionEdit(input)
					: withDesign(fieldsOf(input), design),
			},
			{ session }
		);
		await saveDesign(session, actor, doc._id, design);
		await WorkshopImageModel.deleteMany({ workshopId: doc._id }, { session });
		await WorkshopStatModel.deleteMany({ workshopId: doc._id }, { session });
		if (input.screenshots.length) {
			await WorkshopImageModel.insertMany(
				input.screenshots.map((s, position) => ({
					...s,
					position,
					workshopId: doc._id,
				})),
				{ session }
			);
		}
		if (input.type === "Weapon" && input.weaponStats.length) {
			await WorkshopStatModel.insertMany(
				input.weaponStats.map((s, position) => ({
					...s,
					position,
					workshopId: doc._id,
				})),
				{ session }
			);
		}
		await WorkshopChangelogModel.create(
			[
				{
					description: changelog.description,
					steamId: actor.steamId ?? undefined,
					title: changelog.title,
					userId: toObjectId(actor.id),
					workshopId: doc._id,
				},
			],
			{ session }
		);
	});
	return { id: String(doc._id) };
}

/**
 * POST /submissions/:id/rating — deprecated alias of the vote
 * (PUT /submissions/:id/vote, ./submission-votes): yes = upvote, no = downvote.
 */
export async function rateSubmission(actor: Actor, id: string, yes: boolean) {
	const vote = await setSubmissionVote(actor, id, yes ? 1 : -1);
	return ratingSummary(vote.upvotes, vote.downvotes);
}

export async function closeSubmission(
	actor: Actor,
	id: string,
	reason: string
) {
	const doc = await findVisibleSubmission(id, actor);
	const mod = isModerator(actor.role);
	const owner = String(doc.userId) === actor.id;
	if (!(mod || (owner && doc.result !== "accepted"))) {
		throw forbiddenError();
	}
	const result: ReviewResult = mod ? "closed_mod" : "closed";
	await withTransaction(async (session) => {
		await WorkshopSubmissionModel.updateOne(
			{ _id: doc._id },
			{ $set: { remarks: reason, result } },
			{ session }
		);
		if (mod) {
			await reverseWorkshopTickets(actor, doc, reason, session);
			await requestRemoval(session, doc._id);
		}
	});
	if (mod) {
		await notifyUser(doc.userId, {
			message: `${workshopLabel(doc)} has been closed by a moderator. (Reason: ${reason})`,
			payload: { href: `/workshop/${doc._id}`, workshopId: String(doc._id) },
			title: "Workshop Submission Closed",
			type: "workshop.closed",
		});
	}
	return { result };
}

/**
 * How notification copy names a submission: its title, plus the legacy
 * number for imported ones — never the 24-character ObjectId.
 */
export function workshopLabel(doc: {
	legacyId?: number | string | null;
	title: string;
}): string {
	return doc.legacyId === null || doc.legacyId === undefined
		? `Your workshop submission "${doc.title}"`
		: `Workshop #${doc.legacyId} "${doc.title}"`;
}

/**
 * `session`: join the caller's transaction (the staff Item Editor accepts a
 * submission together with the item it creates: both or neither).
 */
export async function acceptSubmission(
	actor: Actor,
	id: string,
	session?: ClientSession
) {
	if (!isModerator(actor.role)) {
		throw forbiddenError();
	}
	const doc = await findVisibleSubmission(id, actor);
	if (missionOf(doc)) {
		throw new WorkshopError(
			409,
			WORKSHOP_MISSION_ERROR_CODES.reviewMission,
			"Accept this mission with its review buttons, so it goes into mission pools"
		);
	}
	const run = async (tx: ClientSession) => {
		await WorkshopSubmissionModel.updateOne(
			{ _id: doc._id },
			{ $set: { result: "accepted" } },
			{ session: tx }
		);
		const tickets = await grantWorkshopTickets(actor, doc, tx);
		const earned =
			tickets > 0
				? ` You earned ${tickets} ${tickets === 1 ? "ticket" : "tickets"}.`
				: "";
		await notifyUser(
			doc.userId,
			{
				message: `${workshopLabel(doc)} has been accepted into the game. Thank you for contributing to the community!${earned}`,
				payload: { href: `/workshop/${doc._id}`, workshopId: String(doc._id) },
				title: "Workshop Submission Accepted",
				type: "workshop.accepted",
			},
			tx
		);
		return { result: "accepted" as const, tickets };
	};
	return session ? await run(session) : await withTransaction(run);
}

/** DELETE /submissions/:id — moderators only (soft delete). */
export async function deleteSubmission(
	actor: Actor,
	id: string,
	reason: string
) {
	if (!isModerator(actor.role)) {
		throw forbiddenError();
	}
	const doc = await findVisibleSubmission(id, actor);
	await withTransaction(async (session) => {
		await WorkshopSubmissionModel.updateOne(
			{ _id: doc._id },
			{ $set: { deleted: true, remarks: reason } },
			{ session }
		);
		await reverseWorkshopTickets(actor, doc, reason, session);
		await requestRemoval(session, doc._id);
	});
	return { ok: true };
}
