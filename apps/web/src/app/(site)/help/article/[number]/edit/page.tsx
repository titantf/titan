import type { HelpArticleView, HelpCategory } from "@hype/contracts/support";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { ArticleEditor } from "@/components/support/article-editor";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { apiGet } from "@/lib/api";
import { parseRouteNumber } from "@/lib/route-params";
import { NOINDEX } from "@/lib/seo";

export const metadata: Metadata = { ...NOINDEX, title: "Edit Article" };

export default async function EditArticlePage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const { number } = await params;
	const n = parseRouteNumber(number);
	if (n === null) {
		notFound();
	}
	const [res, cats] = await Promise.all([
		load<HelpArticleView>(`/api/support/help/articles/${n}`, { count: 0 }),
		apiGet<{ items: HelpCategory[] }>("/api/support/help/categories"),
	]);
	if (!res.ok) {
		notFound();
	}
	const { article, canModerate } = res.data;
	return (
		<PageContainer className="max-w-4xl">
			<SupportTabs />
			<BackLink className="mb-3" href={`/help/article/${n}` as Route}>
				Back to article
			</BackLink>
			<PageHeader description={`Article #${n}`} title="Edit Article" />
			{canModerate ? (
				<ArticleEditor
					categories={cats.items}
					initial={{
						categoryId: article.category.id,
						content: article.content ?? "",
						featured: article.featured,
						icon: article.icon === "file-text" ? "" : article.icon,
						title: article.title,
					}}
					isStaff
					number={n}
				/>
			) : (
				<p className="rounded-lg bg-tint p-4 text-muted-foreground text-sm">
					Players are not allowed to edit articles.
				</p>
			)}
		</PageContainer>
	);
}
