import type { ForumReplySort } from "@hype/contracts/forum";
import { htmlToPlainText } from "@hype/contracts/html-text";
import { cn } from "@hype/ui/lib/utils";
// Legacy forum/thread/<id> (forum.php?id= + load_thread.php). `?source` opens the
// "View Source" mode; `?edit` redirects to the edit form.
import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { ComposerRoot } from "@/components/composer/composer-root";
import { RelatedThreads } from "@/components/forum/related-threads";
import { parseReplySort } from "@/components/forum/reply-sort";
import { ThreadInsightsSlot } from "@/components/forum/thread-insights-slot";
import { ThreadView } from "@/components/forum/thread-view";
import {
	COMMENTS_PAGE_SIZE,
	type CommentItem,
	type ForumCommentList,
	type RelatedThreads as Related,
	type ThreadDetail,
} from "@/components/forum/types";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { describe, NOINDEX, pageMetadata } from "@/lib/seo";
import { type CommentInput, forumPostingNode } from "@/lib/seo-schema";

const getThread = cache((id: string) =>
	apiGetOrNull<ThreadDetail>(`/api/forum/threads/${encodeURIComponent(id)}`)
);

const ID_RE = /^(?:[a-f0-9]{24}|\d{1,10})$/i;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/;

/** Comments and related threads of a live thread, read in parallel. */
function threadReads(id: string, sort: ForumReplySort) {
	const reads = Promise.all([
		apiGetForPage<ForumCommentList>(`/api/forum/threads/${id}/comments`, {
			limit: COMMENTS_PAGE_SIZE,
			sort,
		}),
		apiGetForPage<Related>(`/api/forum/threads/${id}/related`),
	]);
	// Started before the thread is known: a missing or deleted thread never
	// awaits it, so its failure must not become an unhandled rejection.
	reads.catch(() => undefined);
	return reads;
}

export async function generateMetadata({
	params,
}: {
	params: Promise<{ id: string }>;
}): Promise<Metadata> {
	const { id } = await params;
	const detail = ID_RE.test(id) ? await getThread(id) : null;
	if (!detail) {
		return { title: "Thread not found" };
	}
	if (detail.thread.deleted !== 0) {
		return { ...NOINDEX, title: "Deleted thread" };
	}
	const title = `${detail.thread.title} · Forum`;
	return pageMetadata({
		description:
			describe(htmlToPlainText(detail.thread.html)) ||
			`${detail.thread.title}, a thread on the titan.tf forum.`,
		// opengraph-image.tsx next to this page draws the thread's card.
		image: null,
		path: `/forum/thread/${detail.thread.id}`,
		title,
		type: "article",
	});
}

/** A first-page comment (and its replies) as a schema.org Comment; folded ones stay out. */
function commentInput(comment: CommentItem, threadPath: string): CommentInput {
	return {
		author: comment.author,
		datePublished: comment.createdAt,
		likes: comment.likes,
		replies: comment.replies
			.filter((reply) => !reply.fold)
			.map((reply) => commentInput(reply, threadPath)),
		text: htmlToPlainText(comment.html),
		url: `${threadPath}#comment-${comment.id}`,
	};
}

/** DiscussionForumPosting + breadcrumbs of a live thread. */
function threadJsonLd(
	thread: ThreadDetail["thread"],
	comments: ForumCommentList
) {
	const path = `/forum/thread/${thread.id}`;
	const [category] = thread.tags;
	return [
		forumPostingNode({
			author: thread.author,
			commentCount: thread.comments,
			comments: comments.items
				.filter((comment) => !comment.fold)
				.map((comment) => commentInput(comment, path)),
			dateModified: thread.editedAt,
			datePublished: thread.createdAt,
			headline: thread.title,
			likeCount: thread.reactions,
			path,
			section: category?.name,
			text: htmlToPlainText(thread.html),
			viewCount: thread.views,
		}),
		breadcrumbList([
			{ name: "Forum", path: "/forum" },
			...(category
				? [{ name: category.name, path: `/forum/category/${category.id}` }]
				: []),
			{ name: thread.title, path },
		]),
	];
}

export default async function ThreadPage({
	params,
	searchParams,
}: {
	params: Promise<{ id: string }>;
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const [{ id }, query] = await Promise.all([params, searchParams]);
	if (!ID_RE.test(id)) {
		notFound();
	}
	const sort = parseReplySort(query.sort);
	// A lowercase ObjectId is already the canonical id: start the comment and
	// related reads together with the thread read instead of after it.
	const early = OBJECT_ID_RE.test(id) ? threadReads(id, sort) : null;
	const detail = await getThread(id);
	if (!detail) {
		notFound();
	}
	const canonicalId = detail.thread.id;
	if ("edit" in query && detail.viewer.canEdit) {
		redirect(`/forum/thread/${canonicalId}/edit` as Route);
	}
	const none: [ForumCommentList, Related | null] = [
		{ items: [], total: 0 },
		null,
	];
	const [comments, related] =
		detail.thread.deleted === 0
			? await (early && canonicalId === id
					? early
					: threadReads(canonicalId, sort))
			: none;
	const { thread, viewer } = detail;
	// Replies go through the floating composer; signed out, it offers the sign-in.
	const replyable =
		thread.deleted === 0 &&
		!thread.locked &&
		!thread.archived &&
		(viewer.canComment || !viewer.signedIn);
	// Its author and staff get the Insights card (#1213), on a computer beside
	// the thread (canDelete: the author or a mod, on a live thread).
	const insights = viewer.canDelete;
	const aside = Boolean(related) || insights;

	return (
		<PageContainer>
			{thread.deleted === 0 ? (
				<JsonLd data={threadJsonLd(thread, comments)} />
			) : null}
			<div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
				<div className="min-w-0">
					{/* The reply bar ends this column: right under the replies, however
					    long the list beside them is (#1221). */}
					<ComposerRoot replyable={replyable} replyTo={thread.author.name}>
						<ThreadView
							initial={detail}
							initialComments={comments}
							initialSource={"source" in query}
							replySort={sort}
						/>
					</ComposerRoot>
				</div>
				{aside ? (
					<aside
						// Only the card in it: that shows in the thread column on a phone.
						// The card scrolls away; the related list below it stays put
						// (sticky, and it scrolls inside itself).
						className={cn("space-y-4", !related && "max-lg:hidden")}
					>
						{insights ? (
							<ThreadInsightsSlot className="hidden lg:flex" detail={detail} />
						) : null}
						{related ? (
							<div className="lg:sticky lg:top-16">
								<RelatedThreads related={related} />
							</div>
						) : null}
					</aside>
				) : null}
			</div>
		</PageContainer>
	);
}
