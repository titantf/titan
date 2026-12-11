import { Button } from "@hype/ui/components/button";
import { PlusIcon, RssIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { BlogGrid } from "@/components/social/content-cards";
import { ContentIndex } from "@/components/social/content-index";
import type { BlogCard, ListResponse } from "@/components/social/types";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = {
	description: "News, updates and articles.",
	title: "Blog",
};

export default async function BlogIndexPage({
	searchParams,
}: {
	searchParams: Promise<{ q?: string; sort?: string; year?: string }>;
}) {
	const { q = "", sort, year } = await searchParams;
	const data = await apiGet<ListResponse<BlogCard>>("/api/social/blog", {
		q: q.trim() || undefined,
	});
	return (
		<PageContainer>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href="/patches" />}
							size="sm"
							variant="outline"
						>
							Patch notes
						</Button>
						<Button
							nativeButton={false}
							render={<a aria-label="RSS feed" href="/api/social/rss/blogs" />}
							size="sm"
							variant="ghost"
						>
							<RssIcon /> RSS
						</Button>
						{data.canEdit ? (
							<Button
								nativeButton={false}
								render={<Link href="/blog/new" />}
								size="sm"
							>
								<PlusIcon /> New post
							</Button>
						) : null}
					</>
				}
				description="News, updates and articles."
				title="Blog"
			/>
			<ContentIndex
				data={data}
				emptyTitle="No blog posts published"
				grid={(items, words) => <BlogGrid items={items} words={words} />}
				noun={["post", "posts"]}
				params={{ sort, year }}
				path="/blog"
				placeholder="Search posts, e.g. christmas or trading"
				query={q}
				searchLabel="Search blog posts"
			/>
		</PageContainer>
	);
}
