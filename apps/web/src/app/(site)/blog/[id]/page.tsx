import { ClockIcon } from "lucide-react";
import type { Metadata, Route } from "next";

import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { blogHref, patchHref } from "@/components/social/content-cards";
import { ContentDetail, RelatedCard } from "@/components/social/content-detail";
import type { BlogDetail } from "@/components/social/types";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";

interface Props {
	params: Promise<{ id: string }>;
}

/** 404 → notFound(), other API errors reach the error boundary (no silent 404s). */
const load = (id: string) =>
	apiGetForPage<{ blog: BlogDetail; canEdit: boolean }>(
		`/api/social/blog/${encodeURIComponent(id)}`
	);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await apiGetOrNull<{ blog: BlogDetail }>(
		`/api/social/blog/${encodeURIComponent((await params).id)}`
	);
	if (!data) {
		return { title: "Blog post not found" };
	}
	return {
		description: data.blog.description,
		openGraph: data.blog.banner ? { images: [data.blog.banner] } : undefined,
		title: data.blog.title,
	};
}

export default async function BlogPostPage({ params }: Props) {
	const { blog, canEdit } = await load((await params).id);
	return (
		<PageContainer className="max-w-3xl">
			<BackLink href="/updates?type=blog">Blog</BackLink>
			<ContentDetail
				author={blog.author}
				banner={blog.banner}
				draftLabel="This blog post is currently not visible to the public."
				editHref={
					(canEdit ? `/blog/${blog.id}/edit` : undefined) as Route | undefined
				}
				feedPostId={blog.feedPostId}
				html={blog.html}
				kind="blog"
				likeCount={blog.likeCount}
				liked={blog.liked}
				meta={
					<span className="inline-flex items-center gap-1">
						<ClockIcon className="size-3.5" /> {blog.readingTime} read
					</span>
				}
				previous={
					blog.previous
						? { href: blogHref(blog.previous.id), label: blog.previous.title }
						: null
				}
				publishedAt={blog.publishedAt}
				related={
					blog.patch ? (
						<RelatedCard
							banner={blog.patch.banner}
							href={patchHref(blog.patch.number)}
							kicker="Patch notes"
							title={`Patch ${blog.patch.number}`}
						/>
					) : null
				}
				title={blog.title}
				viewCount={blog.viewCount}
				viewEndpoint={
					blog.visible ? `/api/social/blog/${blog.id}/view` : undefined
				}
				visible={blog.visible}
			/>
		</PageContainer>
	);
}
