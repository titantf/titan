// Help center writes: player/staff articles, moderation, votes (help.php, update_article.php,
// review.php, upvote/downvote_article.php, _help_article_vote.php).
import type { HelpArticleStatus } from "@hype/db";
import {
	HelpArticleModel,
	HelpCategoryModel,
	HelpFeedbackModel,
	nextSupportNumber,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../../admin/logs";
import { SupportError, supportForbidden, supportNotFound } from "../errors";
import { ObjectId } from "../mongo";
import { notifyUser } from "../notify";
import type { Actor } from "../tickets";
import { isStaffRole } from "../tickets";
import { articleHref, voteTallies } from "./shared";

export interface ArticleInput {
	categoryId: string | null;
	content: string;
	featured?: boolean;
	icon?: string;
	title: string;
}

async function assertCategory(categoryId: string | null) {
	if (categoryId === null) {
		return null;
	}
	const cat = await HelpCategoryModel.exists({ _id: categoryId });
	if (!cat) {
		throw new SupportError(400, "INVALID_CATEGORY", "Unknown topic.");
	}
	return new ObjectId(categoryId);
}

/** New article: staff publish directly, players go to the review queue (status pending). */
export async function createArticle(actor: Actor, input: ArticleInput) {
	const categoryId = await assertCategory(input.categoryId);
	const staff = isStaffRole(actor.role);
	const article = await withTransaction(async (session) => {
		const number = await nextSupportNumber("help_article", HelpArticleModel);
		const [doc] = await HelpArticleModel.create(
			[
				{
					authorId: actor.userId,
					categoryId,
					content: input.content,
					editedAt: new Date(),
					featured: staff ? (input.featured ?? false) : false,
					icon: input.icon ?? "",
					number,
					status: staff ? "published" : "pending",
					steamId: actor.steamId ?? undefined,
					title: input.title,
				},
			],
			{ session }
		);
		return doc;
	});
	if (!article) {
		throw new Error("article insert failed");
	}
	return { number: article.number, status: article.status };
}

/** Staff edit (legacy help_edit.php / help.php?edit): sets date=now, keeps status. */
export async function updateArticle(
	number: number,
	actor: Actor,
	input: Partial<ArticleInput>
) {
	if (!isStaffRole(actor.role)) {
		throw supportForbidden("Players are not allowed to edit articles.");
	}
	const set: Record<string, unknown> = { editedAt: new Date() };
	if (input.categoryId !== undefined) {
		set.categoryId = await assertCategory(input.categoryId);
	}
	for (const key of ["title", "content", "icon", "featured"] as const) {
		if (input[key] !== undefined) {
			set[key] = input[key];
		}
	}
	const doc = await HelpArticleModel.findOneAndUpdate(
		{ number },
		{ $set: set },
		{ returnDocument: "after" }
	).lean();
	if (!doc) {
		throw supportNotFound("This article does not exist.");
	}
	return { number: doc.number, status: doc.status };
}

export type ArticleModeration = "approve" | "reject" | "restore";

const MODERATION: Record<
	ArticleModeration,
	{
		from: HelpArticleStatus[];
		to: HelpArticleStatus;
		title: string;
		message: (n: number, title: string) => string;
	}
> = {
	approve: {
		from: ["pending"],
		message: (n, t) =>
			`Article #${n} "${t}" has been reviewed and approved by a moderator. Thank you for contributing and we hope you keep up the good work!`,
		title: "Article Approved",
		to: "published",
	},
	reject: {
		from: ["pending", "published"],
		message: (n, t) =>
			`Article #${n} "${t}" has been reviewed and unfortunately rejected. We thank you for your contribution.`,
		title: "Article Rejected",
		to: "rejected",
	},
	restore: {
		from: ["rejected"],
		message: (n, t) => `Article #${n} "${t}" has been restored.`,
		title: "Article Restored",
		to: "published",
	},
};

/** Approve / Reject (= Delete) / Restore + notify the author. Repeating an action is a no-op. */
export async function moderateArticle(
	number: number,
	actor: Actor,
	action: ArticleModeration,
	reason?: string
) {
	if (!isStaffRole(actor.role)) {
		throw supportForbidden();
	}
	if (action === "reject" && !reason?.trim()) {
		throw new SupportError(
			400,
			"REASON_REQUIRED",
			"Give a reason for rejecting."
		);
	}
	const rule = MODERATION[action];
	return await withTransaction(async (session) => {
		const doc = await HelpArticleModel.findOneAndUpdate(
			{ number, status: { $in: rule.from } },
			{ $set: { status: rule.to } },
			{ returnDocument: "after", session, timestamps: true }
		).lean();
		if (!doc) {
			const exists = await HelpArticleModel.exists({ number }).session(session);
			if (!exists) {
				throw supportNotFound("This article does not exist.");
			}
			const current = await HelpArticleModel.findOne({ number }, { status: 1 })
				.session(session)
				.lean();
			return { changed: false, number, status: current?.status ?? rule.to };
		}
		const why = reason?.trim() ? ` (${reason.trim()})` : "";
		await logStaffAction(
			{ id: actor.userId, name: actor.name, steamId: actor.steamId },
			`${action === "reject" ? "rejected" : `${action}d`} help article #${doc.number} "${doc.title}"${why}`,
			{ session }
		);
		if (String(doc.authorId) !== actor.userId) {
			await notifyUser(
				doc.authorId,
				{
					href: articleHref(doc.number),
					message: `${rule.message(doc.number, doc.title)}${action === "reject" && reason ? ` Reason: ${reason.trim()}` : ""}`,
					ref: doc.number,
					title: rule.title,
					type: `support.article.${action}`,
				},
				session
			);
		}
		return { changed: true, number, status: doc.status };
	});
}

/** Helpfulness vote (0 bad, 1 good, 2 fair); one per user per article (upsert). */
export async function voteArticle(
	number: number,
	actor: Actor,
	response: 0 | 1 | 2
) {
	const article = await HelpArticleModel.findOne(
		{ number, status: "published" },
		{ _id: 1 }
	).lean();
	if (!article) {
		throw supportNotFound(
			"The article you were trying to vote on does not exist."
		);
	}
	await HelpFeedbackModel.updateOne(
		{ articleId: article._id, userId: actor.userId },
		{
			$set: { response, steamId: actor.steamId ?? undefined },
			$setOnInsert: { articleId: article._id, userId: actor.userId },
		},
		{ upsert: true }
	);
	return { myVote: response, votes: await voteTallies(article._id) };
}

/** Staff review queue (legacy external/admin/help.php + review.php). */
