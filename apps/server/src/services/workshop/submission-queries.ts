// Read side of workshop submissions: the filtered list and the detail page.

import {
	mongoose,
	type ReviewResult,
	WorkshopChangelogModel,
	WorkshopCommentModel,
	WorkshopImageModel,
	WorkshopRatingModel,
	WorkshopStatModel,
	type WorkshopSubmission,
	WorkshopSubmissionModel,
	type WorkshopType,
} from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";
import { asShown } from "../../lib/staff-buttons";
import { renderContentMarkdown } from "../core/format";
import { phraseSearch, SEARCH_MAX_TIME_MS } from "../core/text-search";

import { collectionsOfSubmission } from "./collection-queries";
import {
	type Actor,
	type AuthorView,
	authorOf,
	deletedFilter,
	inSearchSlot,
	isModerator,
	loadAuthors,
	notFoundError,
	type ObjectId,
	toObjectId,
} from "./common";
import { loadDesignView } from "./design-view";
import { type MissionListQuery, missionFilters } from "./mission-rules";
import { loadMissionView } from "./mission-view";
import {
	favouriteIds,
	loadViewerMarks,
	socialOf,
	submissionCards,
} from "./submission-cards";
import {
	ratingSummary,
	SORTS,
	WORKSHOP_PAGE_SIZE,
	type WorkshopSort,
} from "./submission-rules";

/* ---------------------------------- list ---------------------------------- */

export interface WorkshopListQuery extends MissionListQuery {
	items?: string[];
	maps?: string[];
	page: number;
	scope?: ("mine" | "others" | "favourites")[];
	search?: string;
	sort: WorkshopSort;
	statuses?: ReviewResult[];
	types?: WorkshopType[];
}

export async function listSubmissions(
	actor: Actor | null,
	query: WorkshopListQuery
) {
	const and: Record<string, unknown>[] = [
		deletedFilter(isModerator(actor?.role)),
	];
	const q = query.search?.trim();
	if (q) {
		// Phrase match on the workshop_search text index (legacy LIKE '%q%'
		// became an unanchored regex over five fields of every submission).
		and.push({ $text: phraseSearch(q.slice(0, 100)) });
	}
	if (query.types?.length) {
		and.push({ type: { $in: query.types } });
	}
	if (query.statuses?.length) {
		and.push({ result: { $in: query.statuses } });
	}
	if (actor && query.scope?.length) {
		const me = toObjectId(actor.id);
		const ors = query.scope
			.filter((s) => s !== "favourites")
			.map((s) => (s === "mine" ? { userId: me } : { userId: { $ne: me } }));
		if (ors.length) {
			and.push({ $or: ors });
		}
		if (query.scope.includes("favourites")) {
			// "My favourites": at most 500 ids (the cap), one indexed lookup.
			and.push({ _id: { $in: await favouriteIds(actor, "submission") } });
		}
	}
	if (query.items?.length) {
		and.push({ itemType: { $in: query.items } });
	}
	if (query.maps?.length) {
		and.push({
			$or: [
				{ mapTypes: { $in: query.maps } },
				{ missionTypes: { $in: query.maps } },
			],
		});
	}
	and.push(...missionFilters(query));
	const filter = { $and: and };
	const page = { limit: WORKSHOP_PAGE_SIZE, page: query.page };
	const skip = (query.page - 1) * WORKSHOP_PAGE_SIZE;
	const sort = SORTS[query.sort];
	// Tie-breaker in the sort's direction, so one index serves both directions.
	const order = `${sort} ${sort.startsWith("-") ? "-_id" : "_id"}`;
	const run = () =>
		Promise.all([
			WorkshopSubmissionModel.countDocuments(
				filter,
				q ? { maxTimeMS: SEARCH_MAX_TIME_MS } : {}
			),
			WorkshopSubmissionModel.find(filter)
				.sort(order)
				.skip(skip)
				.limit(WORKSHOP_PAGE_SIZE)
				.maxTimeMS(q ? SEARCH_MAX_TIME_MS : 0)
				.lean(),
		]);
	const [total, docs] = await (q ? inSearchSlot(run) : run());
	// Cards carry the viewer's vote and favourite (./submission-cards).
	return pageResult(await submissionCards(docs, actor), total, page);
}

/* --------------------------------- detail --------------------------------- */

export async function findVisibleSubmission(id: string, actor: Actor | null) {
	if (!mongoose.Types.ObjectId.isValid(id)) {
		throw notFoundError("Submission");
	}
	const doc = await WorkshopSubmissionModel.findById(id).lean();
	if (!doc || (doc.deleted && !isModerator(actor?.role))) {
		throw notFoundError("Submission");
	}
	return doc;
}

export const canEditSubmission = (
	doc: { userId: unknown },
	actor: Actor | null
) =>
	Boolean(
		actor && (String(doc.userId) === actor.id || isModerator(actor.role))
	);

type LeanSubmission = WorkshopSubmission & { _id: ObjectId };

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" ? v : 0);
const list = (v: unknown): string[] => (Array.isArray(v) ? v : []);

/** Public fields of a submission document. */
function submissionView(
	doc: LeanSubmission,
	author: AuthorView,
	updatedAt: Date
) {
	return {
		author,
		createdAt: doc.createdAt,
		creator: Boolean(doc.author),
		deleted: Boolean(doc.deleted),
		description: str(doc.description),
		descriptionHtml: renderContentMarkdown(str(doc.description)),
		file: str(doc.file),
		id: String(doc._id),
		itemDescription: str(doc.itemDescription),
		itemFunction: str(doc.itemFunction),
		itemImage: str(doc.itemImage),
		itemName: str(doc.itemName),
		itemPrice: num(doc.itemPrice),
		itemRarity: str(doc.itemRarity),
		itemType: str(doc.itemType),
		mapTypes: list(doc.mapTypes),
		missionTypes: list(doc.missionTypes),
		remarks: str(doc.remarks),
		result: (doc.result ?? "pending") as ReviewResult,
		source: str(doc.source),
		tags: list(doc.tags),
		thumbnail: str(doc.thumbnail),
		title: doc.title,
		type: doc.type,
		updatedAt,
		views: num(doc.views),
		weaponClass: list(doc.weaponClass),
		weaponDescription: str(doc.weaponDescription),
		weaponImage: str(doc.weaponImage),
		weaponName: str(doc.weaponName),
		weaponRarity: str(doc.weaponRarity),
		weaponSlot: str(doc.weaponSlot),
	};
}

export async function getSubmissionDetail(
	id: string,
	actor: Actor | null,
	{ countView = true } = {}
) {
	const found = await findVisibleSubmission(id, actor);
	const doc = countView
		? ((await WorkshopSubmissionModel.findByIdAndUpdate(
				found._id,
				{ $inc: { views: 1 } },
				{ returnDocument: "after" }
			).lean()) ?? found)
		: found;
	const [images, stats, changelogs, myRating, commentCount] = await Promise.all(
		[
			WorkshopImageModel.find({ workshopId: doc._id })
				.sort("position _id")
				.lean(),
			WorkshopStatModel.find({ workshopId: doc._id })
				.sort("position _id")
				.lean(),
			WorkshopChangelogModel.find({ workshopId: doc._id })
				.sort("createdAt _id")
				.lean(),
			actor
				? WorkshopRatingModel.findOne({
						userId: toObjectId(actor.id),
						workshopId: doc._id,
					}).lean()
				: Promise.resolve(null),
			WorkshopCommentModel.countDocuments({ workshopId: doc._id }),
		]
	);
	// The viewer's vote and favourite, and "In N collections".
	const [marks, collections] = await Promise.all([
		loadViewerMarks(actor, [doc._id]),
		collectionsOfSubmission(doc._id),
	]);
	const authors = await loadAuthors([
		doc.userId,
		...changelogs.map((c) => c.userId),
	]);
	// What was made in the Item Designer, and what this viewer may do with its sound.
	const design = await loadDesignView(doc, actor);
	const mission = await loadMissionView(doc, actor);
	const shown = asShown(actor);
	const mod = isModerator(shown?.role);
	const owner = Boolean(actor && String(doc.userId) === actor.id);
	const result = (doc.result ?? "pending") as ReviewResult;
	return {
		...socialOf(doc, marks),
		changelogs: changelogs.map((c) => ({
			author: authorOf(authors, c.userId),
			createdAt: c.createdAt,
			description: c.description ?? "",
			id: String(c._id),
			title: c.title,
		})),
		collections,
		commentCount,
		design,
		images: images.map((i) => ({
			description: i.description ?? "",
			id: String(i._id),
			title: i.title ?? "",
			url: i.url,
		})),
		mission,
		myRating: myRating
			? { createdAt: myRating.createdAt, response: myRating.response }
			: null,
		permissions: {
			// Staff accept a mission into mission pools instead (`mission.canReview`).
			canAccept: mod && result !== "accepted" && mission === null,
			canClose: mod || (owner && result !== "accepted"),
			canEdit: canEditSubmission(doc, shown),
		},
		rating: ratingSummary(doc.ratingYes ?? 0, doc.ratingNo ?? 0),
		stats: stats.map((s) => ({
			description: s.description ?? "",
			id: String(s._id),
			type: s.type ?? "",
		})),
		submission: submissionView(
			doc,
			authorOf(authors, doc.userId),
			changelogs.at(-1)?.createdAt ?? doc.createdAt
		),
	};
}
