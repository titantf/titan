import { ClockIcon } from "lucide-react";
import type { Metadata, Route } from "next";

import { AdSlot } from "@/components/ads/ad-slot";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { blogHref, patchHref } from "@/components/social/content-cards";
import { ContentDetail, RelatedCard } from "@/components/social/content-detail";
import type { BlogDetail } from "@/components/social/types";
import { apiGetForPage, apiGetOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { articleNode, htmlText } from "@/lib/seo-schema";
import { firstText, isoOrUndefined } from "@/lib/seo-schema-content";

interface Props {
	params: Promise<{ id: string }>;
}

/** 404 → notFound(), other API errors reach the error boundary (no silent 404s). */
const load = (id: string) =>
	apiGetForPage<{ blog: BlogDetail; canEdit: boolean }>(
		`/api/social/blog/${encodeURIComponent(id)}`
	);

/** The post's own description, else its text, else who wrote it. */
const descriptionOf = (blog: BlogDetail) =>
	firstText(
		blog.description,
		htmlText(blog.html),
		blog.author ? `A blog post by ${blog.author.name}.` : null
	) || `${blog.title}, a titan.tf blog post.`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await apiGetOrNull<{ blog: BlogDetail }>(
		`/api/social/blog/${encodeURIComponent((await params).id)}`
	);
	if (!data) {
		return { title: "Blog post not found" };
	}
	const { blog } = data;
	return pageMetadata({
		article: { publishedTime: blog.publishedAt },
		description: descriptionOf(blog),
		// opengraph-image.tsx next to this page shares the banner.
		image: null,
		// Drafts open for editors only; they stay out of search.
		noindex: !blog.visible,
		path: blogHref(blog.id),
		title: blog.title,
		type: "article",
	});
}

export default async function BlogPostPage({ params }: Props) {
	const { blog, canEdit } = await load((await params).id);
	const path = blogHref(blog.id);
	return (
		<PageContainer className="max-w-3xl">
			<JsonLd
				data={[
					articleNode({
						author: blog.author,
						datePublished: isoOrUndefined(blog.publishedAt),
						description: descriptionOf(blog),
						headline: blog.title,
						image: blog.banner || null,
						path,
						type: "BlogPosting",
					}),
					breadcrumbList([
						{ name: "Updates", path: "/updates" },
						{ name: "Blog", path: "/updates?type=blog" },
						{ name: blog.title, path },
					]),
				]}
			/>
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
			<AdSlot />
		</PageContainer>
	);
}
