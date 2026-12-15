// Help center content pack sync (job "help-center-sync"). Writes the articles
// in ./pack into the help center: rewrites of the legacy articles (matched by
// number) and new ones (matched by slug, created with the pack's number).
//
// An article is written only while it is behind its pack revision
// (`editedAt < revised`). Writing sets `editedAt = revised`, so a run with
// nothing new is a no-op, a staff edit after that (editedAt = now) is kept,
// and a re-run of the legacy import (which puts back the 2021 text and date)
// is undone on the next run. Bump an article's `revised` to ship a new text
// over staff edits too.
//
// A copy nobody edited (`editedAt` is still the pack's `revised`) follows the
// pack's title and text without a bump, so a fix across many articles, such as
// a moved link, cannot stay behind in the database (#446).
//
// Status: an article the pack wrote before (it carries the pack slug) keeps
// its status, so a staff rejection stands. A legacy article the pack claims
// for the first time, and every article it creates, is published.
//
// Topics are only touched for the articles a run writes: looked up by slug,
// then by name or a former name, created when missing, and given the pack's
// name, description and order. A topic staff rename later is left alone.
import {
	HelpArticleModel,
	HelpCategoryModel,
	nextSupportNumber,
	UserModel,
} from "@hype/db";
import type { Types } from "mongoose";

import {
	HELP_PACK_ARTICLES,
	HELP_PACK_CATEGORIES,
	type HelpPackArticle,
	type HelpPackCategory,
} from "./pack";

export interface HelpSyncResult {
	categoriesCreated: number;
	created: number;
	/** No root/admin user yet to author new articles (empty database). */
	noAuthor: boolean;
	unchanged: number;
	updated: number;
}

interface ArticleRow {
	_id: Types.ObjectId;
	content?: string | null;
	editedAt?: Date | null;
	number: number;
	slug?: string | null;
	title?: string | null;
}

interface CategoryRow {
	_id: Types.ObjectId;
	name: string;
	slug?: string | null;
}

/** The earliest root account, else the earliest admin: author of new articles. */
async function packAuthor() {
	for (const role of ["root", "admin"]) {
		// biome-ignore lint/performance/noAwaitInLoops: at most two lookups, in order
		const user = await UserModel.findOne({ role }, { steamId: 1 })
			.sort({ _id: 1 })
			.lean<{ _id: Types.ObjectId; steamId?: string | null }>();
		if (user) {
			return user;
		}
	}
	return null;
}

function categoryFinder(rows: CategoryRow[]) {
	return (pack: HelpPackCategory) =>
		rows.find((c) => c.slug === pack.key) ??
		rows.find((c) => c.name === pack.name) ??
		rows.find((c) => pack.legacyNames.includes(c.name));
}

/** Topic ids for the given pack categories, created or renamed as needed. */
async function ensureCategories(
	keys: ReadonlySet<string>,
	result: HelpSyncResult
) {
	const rows = await HelpCategoryModel.find({}, { name: 1, slug: 1 })
		.sort({ _id: 1 })
		.lean<CategoryRow[]>();
	const find = categoryFinder(rows);
	const ids = new Map<string, Types.ObjectId>();
	for (const pack of HELP_PACK_CATEGORIES) {
		if (!keys.has(pack.key)) {
			continue;
		}
		const fields = {
			description: pack.description,
			name: pack.name,
			priority: pack.priority,
			slug: pack.key,
		};
		const existing = find(pack);
		if (existing) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of topics, run once per pack revision
			await HelpCategoryModel.updateOne(
				{ _id: existing._id },
				{ $set: fields }
			);
			ids.set(pack.key, existing._id);
		} else {
			const created = await HelpCategoryModel.create(fields);
			ids.set(pack.key, created._id);
			result.categoriesCreated += 1;
		}
	}
	return ids;
}

const isBehind = (row: ArticleRow | undefined, article: HelpPackArticle) =>
	!row?.editedAt || row.editedAt.getTime() < Date.parse(article.revised);

/** The pack's own copy, not edited since, whose text the pack has changed. */
const isOutdatedCopy = (
	row: ArticleRow | undefined,
	article: HelpPackArticle
): row is ArticleRow =>
	row?.slug === article.slug &&
	row.editedAt?.getTime() === Date.parse(article.revised) &&
	(row.content !== article.content || row.title !== article.title);

export async function syncHelpCenter(): Promise<HelpSyncResult> {
	const result: HelpSyncResult = {
		categoriesCreated: 0,
		created: 0,
		noAuthor: false,
		unchanged: 0,
		updated: 0,
	};
	const rows = await HelpArticleModel.find(
		{},
		{ content: 1, editedAt: 1, number: 1, slug: 1, title: 1 }
	).lean<ArticleRow[]>();
	const bySlug = new Map(
		rows.filter((r) => r.slug).map((r) => [r.slug as string, r])
	);
	const byNumber = new Map(rows.map((r) => [r.number, r]));
	const rowFor = (a: HelpPackArticle) =>
		bySlug.get(a.slug) ??
		(a.legacy ? byNumber.get(a.number) : undefined) ??
		undefined;

	const due = HELP_PACK_ARTICLES.filter((a) => isBehind(rowFor(a), a));
	result.unchanged = HELP_PACK_ARTICLES.length - due.length;
	for (const article of HELP_PACK_ARTICLES) {
		const row = rowFor(article);
		if (isOutdatedCopy(row, article)) {
			// `editedAt` in the filter: a staff edit made meanwhile wins.
			// biome-ignore lint/performance/noAwaitInLoops: one write per article, only when its pack text changed
			await HelpArticleModel.updateOne(
				{ _id: row._id, editedAt: row.editedAt },
				{ $set: { content: article.content, title: article.title } }
			);
			result.unchanged -= 1;
			result.updated += 1;
		}
	}
	if (due.length === 0) {
		return result;
	}
	const needsCreate = due.some((a) => !rowFor(a));
	const author = needsCreate ? await packAuthor() : null;
	result.noAuthor = needsCreate && !author;
	const writable = due.filter((a) => rowFor(a) || author);
	if (writable.length === 0) {
		return result;
	}
	const categoryIds = await ensureCategories(
		new Set(writable.map((a) => a.category)),
		result
	);

	const fieldsFor = (article: HelpPackArticle) => ({
		categoryId: categoryIds.get(article.category) ?? null,
		content: article.content,
		editedAt: new Date(article.revised),
		featured: article.featured,
		slug: article.slug,
		title: article.title,
	});
	const createArticle = async (article: HelpPackArticle, number: number) => {
		if (!author) {
			return;
		}
		await HelpArticleModel.create({
			...fieldsFor(article),
			authorId: author._id,
			number,
			status: "published",
			steamId: author.steamId ?? undefined,
		});
		result.created += 1;
	};
	// Pack numbers first; an article whose number someone else took gets the
	// next free number after all of them.
	const moved: HelpPackArticle[] = [];
	for (const article of writable) {
		const row = rowFor(article);
		if (row) {
			const claim = row.slug === article.slug ? {} : { status: "published" };
			// biome-ignore lint/performance/noAwaitInLoops: one write per article, only when its pack revision is new
			await HelpArticleModel.updateOne(
				{ _id: row._id },
				{ $set: { ...fieldsFor(article), ...claim } }
			);
			result.updated += 1;
		} else if (byNumber.has(article.number)) {
			moved.push(article);
		} else {
			await createArticle(article, article.number);
		}
	}
	for (const article of moved) {
		// biome-ignore lint/performance/noAwaitInLoops: numbers are drawn one after another
		const number = await nextSupportNumber("help_article", HelpArticleModel);
		await createArticle(article, number);
	}
	return result;
}
