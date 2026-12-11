// Help center shared helpers: article cards, category names, vote tallies.
import type { HelpArticleStatus } from "@hype/db";
import { HELP_FEEDBACK, HelpCategoryModel, HelpFeedbackModel } from "@hype/db";

import { renderMarkdown, toPlainText } from "../../../lib/sanitize";
import type { ObjectIdType } from "../mongo";

export const DEFAULT_ARTICLE_ICON = "file-text";

export const articleHref = (n: number) => `/help/article/${n}`;

/** Card excerpt: plain text, '#' removed, 250 chars (legacy help_topics.php). */
export function articleExcerpt(markdown: string, max = 250): string {
	const text = toPlainText(renderMarkdown(markdown)).replace(/#/gu, "").trim();
	return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

export interface ArticleListDoc {
	_id: ObjectIdType;
	categoryId?: ObjectIdType | null;
	content: string;
	editedAt: Date;
	featured?: boolean;
	icon?: string;
	number: number;
	status: HelpArticleStatus;
	title: string;
	views: number;
}

export const ARTICLE_LIST_FIELDS = {
	categoryId: 1,
	content: 1,
	editedAt: 1,
	featured: 1,
	icon: 1,
	number: 1,
	status: 1,
	title: 1,
	views: 1,
} as const;

export async function categoryNames() {
	const cats = await HelpCategoryModel.find({}, { name: 1 }).lean();
	return new Map(cats.map((c) => [String(c._id), c.name]));
}

export function toCard(a: ArticleListDoc, names: Map<string, string>) {
	return {
		category: a.categoryId
			? {
					id: String(a.categoryId),
					name: names.get(String(a.categoryId)) ?? "General",
				}
			: { id: null, name: "General" },
		editedAt: a.editedAt,
		excerpt: articleExcerpt(a.content),
		icon: a.icon || DEFAULT_ARTICLE_ICON,
		id: String(a._id),
		number: a.number,
		status: a.status,
		title: a.title,
		views: a.views,
	};
}

/** Help center home: categories (priority ASC) with counts + top 5, featured FAQ, my article count. */

export async function voteTallies(articleId: ObjectIdType) {
	const rows = await HelpFeedbackModel.aggregate<{ _id: number; n: number }>([
		{ $match: { articleId } },
		{ $group: { _id: "$response", n: { $sum: 1 } } },
	]);
	const by = new Map(rows.map((r) => [r._id, r.n]));
	const yes = by.get(HELP_FEEDBACK.good) ?? 0;
	const no = by.get(HELP_FEEDBACK.bad) ?? 0;
	const meh = by.get(HELP_FEEDBACK.fair) ?? 0;
	const total = yes + no + meh;
	return {
		meh,
		no,
		total,
		yes,
		yesPercent: total > 0 ? Math.round((yes / total) * 10_000) / 100 : null,
	};
}

/** Next article: next higher number in the same category; else first other in category; else next category; else general. */
