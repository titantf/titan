import { htmlToPlainText } from "@hype/contracts/html-text";
// Legacy forum/thread/<id> (forum.php?id= + load_thread.php). `?source` opens the
// "View Source" mode; `?edit` redirects to the edit form.
import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { ComposerRoot } from "@/components/composer/composer-root";
import { RelatedThreads } from "@/components/forum/related-threads";
import { ThreadView } from "@/components/forum/thread-view";
import {
	COMMENTS_PAGE_SIZE,
	type ForumCommentList,
	type RelatedThreads as Related,
	type ThreadDetail,
} from "@/components/forum/types";
import { PageContainer } from "@/components/site/page-header";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";

const getThread = cache((id: string) =>
	apiGetOrNull<ThreadDetail>(`/api/forum/threads/${encodeURIComponent(id)}`)
);

const ID_RE = /^(?:[a-f0-9]{24}|\d{1,10})$/i;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/;

/** Comments and related threads of a live thread, read in parallel. */
function threadReads(id: string) {
	const reads = Promise.all([
		apiGetForPage<ForumCommentList>(`/api/forum/threads/${id}/comments`, {
			limit: COMMENTS_PAGE_SIZE,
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
	if (detail?.thread.deleted !== 0) {
		return { title: "Forum" };
	}
	return {
		description: htmlToPlainText(detail.thread.html).slice(0, 500),
		title: `${detail.thread.title} · Forum`,
	};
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
	// A lowercase ObjectId is already the canonical id: start the comment and
	// related reads together with the thread read instead of after it.
	const early = OBJECT_ID_RE.test(id) ? threadReads(id) : null;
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
			? await (early && canonicalId === id ? early : threadReads(canonicalId))
			: none;
	const { thread, viewer } = detail;
	// Replies go through the floating composer; signed out, it offers the sign-in.
	const replyable =
		thread.deleted === 0 &&
		!thread.locked &&
		(viewer.canComment || !viewer.signedIn);

	return (
		<PageContainer>
			<ComposerRoot
				// Desktop: the width of the thread column, beside the related list.
				className={related ? "lg:mr-[calc(280px+2rem)]" : undefined}
				replyable={replyable}
			>
				<div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
					<div className="min-w-0">
						<ThreadView
							initial={detail}
							initialComments={comments}
							initialSource={"source" in query}
						/>
					</div>
					{related ? (
						<aside className="lg:sticky lg:top-16 lg:self-start">
							<RelatedThreads related={related} />
						</aside>
					) : null}
				</div>
			</ComposerRoot>
		</PageContainer>
	);
}
