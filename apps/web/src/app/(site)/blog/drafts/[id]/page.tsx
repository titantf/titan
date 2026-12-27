import {
	BLOG_DRAFTS_HREF,
	BLOG_DRAFTS_PATH,
	blogDraftHref,
} from "@hype/contracts/blog-drafts";
import type { BlogDraftResponse } from "@hype/contracts/blog-drafts-schemas";
import type { Metadata, Route } from "next";

import { DraftStatus } from "@/components/blog-drafts/draft-status";
import { canEditDraft, DraftView } from "@/components/blog-drafts/draft-view";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { apiGetForPage } from "@/lib/api";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "My blog post" };

/** One post of the signed-in writer; someone else's is a 404. */
export default async function BlogDraftPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const { draft, writer } = await apiGetForPage<BlogDraftResponse>(
		`${BLOG_DRAFTS_PATH}/${encodeURIComponent(id)}`,
		undefined,
		{ callbackURL: blogDraftHref(id) }
	);
	return (
		<PageContainer>
			<BackLink href={BLOG_DRAFTS_HREF as Route}>My posts</BackLink>
			<PageHeader
				badge={<DraftStatus status={draft.status} />}
				title={canEditDraft(draft, writer) ? "Edit your post" : draft.title}
			/>
			<DraftView draft={draft} writer={writer} />
		</PageContainer>
	);
}
