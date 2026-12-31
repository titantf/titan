// Seasonal events (titantf/titan#144): what /events/seasonal shows and what
// staff write in /admin/seasonal-events. Every change is in the staff log.
import {
	type SeasonalEvent,
	type SeasonalEventKind,
	type SeasonalEventValues,
	type StaffSeasonalEvent,
	seasonalEventStatus,
} from "@hype/contracts/seasonal-events";
import { type mongoose, SeasonalEventModel } from "@hype/db";

import {
	changedMeanwhile,
	nextVersion,
	versionFilter,
	versionOf,
} from "../../lib/edit-version";
import { notFound } from "../../lib/errors";
import { logStaffAction, type StaffActor } from "../admin/logs";

/** Far more than Titan will ever run; keeps both lists bounded. */
const MAX_LISTED = 200;

interface SeasonalEventDoc {
	_id: mongoose.Types.ObjectId;
	banner?: string;
	endsAt: Date;
	kind: SeasonalEventKind;
	links?: { href: string; label: string }[];
	published?: boolean;
	rewards?: string[];
	startsAt: Date;
	summary: string;
	title: string;
	updatedAt?: Date;
}

const toEvent = (doc: SeasonalEventDoc, now: Date): SeasonalEvent => ({
	banner: doc.banner ?? "",
	endsAt: doc.endsAt.toISOString(),
	id: String(doc._id),
	kind: doc.kind,
	links: (doc.links ?? []).map(({ href, label }) => ({ href, label })),
	rewards: [...(doc.rewards ?? [])],
	startsAt: doc.startsAt.toISOString(),
	status: seasonalEventStatus(doc, now),
	summary: doc.summary,
	title: doc.title,
});

const toStaffEvent = (
	doc: SeasonalEventDoc,
	now: Date
): StaffSeasonalEvent => ({
	...toEvent(doc, now),
	published: doc.published ?? false,
	version: versionOf(doc),
});

/** The published events, newest first. */
export async function listSeasonalEvents(
	now = new Date()
): Promise<SeasonalEvent[]> {
	const docs = await SeasonalEventModel.find({ published: true })
		.sort({ startsAt: -1 })
		.limit(MAX_LISTED)
		.lean<SeasonalEventDoc[]>();
	return docs.map((doc) => toEvent(doc, now));
}

/** Every event, drafts too, newest first. */
export async function listStaffSeasonalEvents(
	now = new Date()
): Promise<StaffSeasonalEvent[]> {
	const docs = await SeasonalEventModel.find({})
		.sort({ startsAt: -1 })
		.limit(MAX_LISTED)
		.lean<SeasonalEventDoc[]>();
	return docs.map((doc) => toStaffEvent(doc, now));
}

export async function createSeasonalEvent(
	actor: StaffActor,
	input: SeasonalEventValues
): Promise<StaffSeasonalEvent> {
	const doc = await SeasonalEventModel.create({
		banner: input.banner,
		createdById: actor.id,
		endsAt: input.endsAt,
		kind: input.kind,
		links: input.links,
		published: input.published,
		rewards: input.rewards,
		startsAt: input.startsAt,
		summary: input.summary,
		title: input.title,
	});
	await logStaffAction(
		actor,
		`added seasonal event "${input.title}" (${String(doc._id)})`
	);
	return toStaffEvent(
		doc.toObject() as unknown as SeasonalEventDoc,
		new Date()
	);
}

/** Replace an event; with a `version`, only while nobody changed it since. */
export async function updateSeasonalEvent(
	actor: StaffActor,
	id: string,
	{ version, ...event }: SeasonalEventValues
): Promise<StaffSeasonalEvent> {
	const doc = await SeasonalEventModel.findOneAndUpdate(
		{ _id: id, ...versionFilter(version) },
		{ $set: { ...event, updatedAt: nextVersion(version) } },
		// The time is set here, so it is always later than the one before.
		{ returnDocument: "after", timestamps: false }
	).lean<SeasonalEventDoc>();
	if (!doc) {
		throw (await SeasonalEventModel.exists({ _id: id }))
			? changedMeanwhile("event")
			: notFound("Seasonal event not found");
	}
	await logStaffAction(actor, `changed seasonal event "${doc.title}" (${id})`);
	return toStaffEvent(doc, new Date());
}

export async function deleteSeasonalEvent(
	actor: StaffActor,
	id: string
): Promise<void> {
	const doc = await SeasonalEventModel.findOneAndDelete({
		_id: id,
	}).lean<SeasonalEventDoc>();
	if (!doc) {
		throw notFound("Seasonal event not found");
	}
	await logStaffAction(actor, `deleted seasonal event "${doc.title}" (${id})`);
}
