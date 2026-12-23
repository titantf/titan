// Help center reads: home, topics, search, article view (support.php help, help_topics.php, help_article.php).

import {
	HelpArticleModel,
	HelpCategoryModel,
	HelpFeedbackModel,
} from "@hype/db";
import { shownRole } from "../../../lib/staff-buttons";
import { renderContentMarkdown } from "../../core/format";

import { SupportError, supportNotFound } from "../errors";
import { isValidObjectId, type ObjectIdType } from "../mongo";
import { loadPeople, personOrUnknown } from "../people";
import { type Actor, escapeRegex, isStaffRole } from "../tickets";
import { withLiveValues } from "./live";
import {
	type ArticleListDoc,
	categoryNames,
	DEFAULT_ARTICLE_ICON,
	ARTICLE_LIST_FIELDS as LIST_FIELDS,
	toCard,
	voteTallies,
} from "./shared";

export async function helpHome(viewer: Actor | null) {
	const [categories, counts, featured, myArticles] = await Promise.all([
		HelpCategoryModel.find().sort({ priority: 1, _id: 1 }).lean(),
		HelpArticleModel.aggregate<{ _id: ObjectIdType | null; n: number }>([
			{ $match: { status: "published" } },
			{ $group: { _id: "$categoryId", n: { $sum: 1 } } },
		]),
		HelpArticleModel.find({ featured: true, status: "published" })
			.sort({ views: -1 })
			.limit(20)
			.lean(),
		viewer
			? HelpArticleModel.countDocuments({ authorId: viewer.userId })
			: Promise.resolve(0),
	]);
	const countBy = new Map(counts.map((c) => [String(c._id), c.n]));
	const featuredText = await Promise.all(
		featured.map((a) => withLiveValues(a.content))
	);
	const top = await Promise.all(
		categories.map((c) =>
			HelpArticleModel.find(
				{ categoryId: c._id, status: "published" },
				{ number: 1, title: 1 }
			)
				.sort({ views: -1, _id: 1 })
				.limit(5)
				.lean()
		)
	);
	return {
		categories: categories.map((c, i) => ({
			articleCount: countBy.get(String(c._id)) ?? 0,
			description: c.description,
			id: String(c._id),
			name: c.name,
			priority: c.priority,
			top: (top[i] ?? []).map((a) => ({ number: a.number, title: a.title })),
		})),
		featured: featured.map((a, i) => ({
			html: renderContentMarkdown(featuredText[i] ?? a.content),
			number: a.number,
			title: a.title,
		})),
		generalCount: countBy.get("null") ?? 0,
		myArticleCount: myArticles,
	};
}

export async function listCategories() {
	const cats = await HelpCategoryModel.find()
		.sort({ priority: 1, _id: 1 })
		.lean();
	return cats.map((c) => ({
		description: c.description,
		id: String(c._id),
		name: c.name,
		priority: c.priority,
	}));
}

/** Topic page (category, "general" or "my") with optional search (legacy help_topics.php). */
export async function helpTopic(
	topic: string,
	viewer: Actor | null,
	q?: string
) {
	const started = performance.now();
	const filter: Record<string, unknown> = {};
	let header: { id: string; name: string; description: string };
	if (topic === "my") {
		if (!viewer) {
			throw new SupportError(401, "UNAUTHORIZED", "Sign in required");
		}
		filter.authorId = viewer.userId;
		filter.status = { $ne: "rejected" };
		header = {
			description: "Great work! Keep on writing more and help others.",
			id: "my",
			name: viewer.name,
		};
	} else if (topic === "general") {
		filter.categoryId = null;
		filter.status = "published";
		header = {
			description: "Articles that do not belong to a topic.",
			id: "general",
			name: "General",
		};
	} else if (topic === "all") {
		filter.status = "published";
		header = { description: "", id: "all", name: "Search Results" };
	} else {
		if (!isValidObjectId(topic)) {
			throw supportNotFound("Topic not found.");
		}
		const cat = await HelpCategoryModel.findById(topic).lean();
		if (!cat) {
			throw supportNotFound("Topic not found.");
		}
		filter.categoryId = cat._id;
		filter.status = "published";
		header = {
			description: cat.description,
			id: String(cat._id),
			name: cat.name,
		};
	}
	const search = q?.trim();
	if (search) {
		const rx = { $options: "i", $regex: escapeRegex(search.slice(0, 100)) };
		filter.$or = [{ title: rx }, { content: rx }];
	}
	const [docs, names] = await Promise.all([
		HelpArticleModel.find(filter, LIST_FIELDS)
			.sort({ editedAt: -1 })
			.limit(200)
			.lean<ArticleListDoc[]>(),
		categoryNames(),
	]);
	return {
		articles: docs.map((a) => toCard(a, names)),
		elapsedSeconds: Number(((performance.now() - started) / 1000).toFixed(4)),
		search: search ?? null,
		topic: header,
		total: docs.length,
	};
}

async function nextArticle(a: {
	_id: ObjectIdType;
	categoryId?: ObjectIdType | null;
	number: number;
}) {
	const base = { status: "published" as const };
	const cat = a.categoryId ?? null;
	const pick = (filter: Record<string, unknown>) =>
		HelpArticleModel.findOne(
			{ ...base, ...filter },
			{ categoryId: 1, number: 1, title: 1 }
		)
			.sort({ number: 1 })
			.lean();
	let next =
		(await pick({ categoryId: cat, number: { $gt: a.number } })) ??
		(await pick({ _id: { $ne: a._id }, categoryId: cat }));
	if (!next) {
		const cats = await HelpCategoryModel.find({}, { _id: 1 })
			.sort({ priority: 1, _id: 1 })
			.lean();
		const idx = cats.findIndex((c) => String(c._id) === String(cat));
		const following = idx >= 0 ? cats[idx + 1] : undefined;
		next =
			(following ? await pick({ categoryId: following._id }) : null) ??
			(await pick({ _id: { $ne: a._id }, categoryId: null }));
	}
	if (!next) {
		return null;
	}
	const names = await categoryNames();
	return {
		category: next.categoryId
			? (names.get(String(next.categoryId)) ?? "General")
			: "General",
		number: next.number,
		title: next.title,
	};
}

/** Article page. Pending/rejected only for author or staff. Increments views. */
export async function getArticle(
	number: number,
	viewer: Actor | null,
	opts: { countView?: boolean } = {}
) {
	const article = await HelpArticleModel.findOne({ number }).lean();
	const isStaff = isStaffRole(viewer?.role);
	const isAuthor = Boolean(
		viewer && String(article?.authorId) === viewer.userId
	);
	if (!article || (article.status !== "published" && !isAuthor && !isStaff)) {
		throw supportNotFound("This article does not exist.");
	}
	// views += 1 on every load (legacy, no dedupe); the editor opts out.
	if (opts.countView !== false) {
		await HelpArticleModel.updateOne(
			{ _id: article._id },
			{ $inc: { views: 1 } },
			{ timestamps: false }
		);
		article.views += 1;
	}
	const cat = article.categoryId
		? await HelpCategoryModel.findById(article.categoryId).lean()
		: null;
	const sameCat = article.categoryId ?? null;
	const [tallies, myVote, next, relatedTopics, people, text] =
		await Promise.all([
			voteTallies(article._id),
			viewer
				? HelpFeedbackModel.findOne(
						{ articleId: article._id, userId: viewer.userId },
						{ response: 1 }
					).lean()
				: Promise.resolve(null),
			nextArticle(article),
			HelpCategoryModel.aggregate<{ _id: ObjectIdType; name: string }>([
				{ $match: sameCat ? { _id: { $ne: sameCat } } : {} },
				{ $sample: { size: 5 } },
				{ $project: { name: 1 } },
			]),
			loadPeople([article.authorId]),
			withLiveValues(article.content),
		]);
	let related = await HelpArticleModel.aggregate<{
		number: number;
		title: string;
	}>([
		{
			$match: {
				_id: { $ne: article._id },
				categoryId: sameCat,
				status: "published",
			},
		},
		{ $sample: { size: 5 } },
		{ $project: { number: 1, title: 1 } },
	]);
	if (related.length === 0) {
		related = await HelpArticleModel.aggregate([
			{ $match: { _id: { $ne: article._id }, status: "published" } },
			{ $sample: { size: 5 } },
			{ $project: { number: 1, title: 1 } },
		]);
	}
	return {
		article: {
			author: personOrUnknown(people, article.authorId),
			category: cat
				? { id: String(cat._id), name: cat.name }
				: { id: null, name: "General" },
			content: isStaff || isAuthor ? article.content : undefined,
			editedAt: article.editedAt,
			featured: article.featured,
			html: renderContentMarkdown(text),
			icon: article.icon || DEFAULT_ARTICLE_ICON,
			id: String(article._id),
			number: article.number,
			status: article.status,
			title: article.title,
			views: article.views,
		},
		canModerate: isStaffRole(shownRole(viewer?.role)),
		myVote: myVote?.response ?? null,
		next,
		related: related.map((r) => ({ number: r.number, title: r.title })),
		relatedTopics: relatedTopics.map((t) => ({
			id: String(t._id),
			name: t.name,
		})),
		votes: tallies,
	};
}
