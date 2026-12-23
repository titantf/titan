import type { HelpArticleView } from "@hype/contracts/support";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	AlertCircleIcon,
	ArrowRightIcon,
	EyeIcon,
	LifeBuoyIcon,
	XCircleIcon,
} from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Num } from "@/components/core/num";
import { PlayerRole } from "@/components/player/player-level";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { Prose } from "@/components/site/prose";
import { RelativeTime } from "@/components/site/relative-time";
import { SIDE_TITLE } from "@/components/site/section-title";
import {
	ArticleModeration,
	ArticleVote,
} from "@/components/support/article-actions";
import { PersonAvatar } from "@/components/support/person-chip";
import { load } from "@/components/support/server-api";
import { SupportTabs } from "@/components/support/support-tabs";
import { parseRouteNumber } from "@/lib/route-params";
import { pageMetadata } from "@/lib/seo";
import { articleNode, htmlText } from "@/lib/seo-schema";
import { firstText, isoOrUndefined } from "@/lib/seo-schema-content";

interface Props {
	params: Promise<{ number: string }>;
}

/**
 * The article, for metadata and page alike (apiGet shares the read, and the
 * view it counts, per render). A malformed number, an unknown article or one
 * the reader may not see (under review, deleted) → notFound().
 */
async function loadArticle(params: Props["params"]) {
	const n = parseRouteNumber((await params).number);
	if (n === null) {
		notFound();
	}
	const res = await load<HelpArticleView>(`/api/support/help/articles/${n}`);
	if (!res.ok) {
		notFound();
	}
	return res.data;
}

type Article = HelpArticleView["article"];

const pathOf = (article: Article) => `/help/article/${article.number}`;
const topicPathOf = (article: Article) =>
	`/help/topics/${article.category.id ?? "general"}`;
const descriptionOf = (article: Article) =>
	firstText(htmlText(article.html), article.content) ||
	`${article.title}, a titan.tf Help Center article.`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { article } = await loadArticle(params);
	return pageMetadata({
		article: { modifiedTime: isoOrUndefined(article.editedAt) },
		description: descriptionOf(article),
		// Under review or deleted: only the author and staff see it.
		noindex: article.status !== "published",
		path: pathOf(article),
		title: `${article.title} · Help Center`,
		type: "article",
	});
}

export default async function HelpArticlePage({ params }: Props) {
	const { article, next, related, relatedTopics, votes, myVote, canModerate } =
		await loadArticle(params);
	const topicHref = topicPathOf(article) as Route;
	return (
		<PageContainer>
			<JsonLd
				data={[
					articleNode({
						author: article.author,
						dateModified: isoOrUndefined(article.editedAt),
						description: descriptionOf(article),
						headline: article.title,
						path: pathOf(article),
						type: "TechArticle",
					}),
					breadcrumbList([
						{ name: "Help Center", path: "/help" },
						{ name: article.category.name, path: topicPathOf(article) },
						{ name: article.title, path: pathOf(article) },
					]),
				]}
			/>
			<SupportTabs />
			<div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
				<article className="min-w-0 space-y-5">
					<div>
						<BackLink className="mb-3" href={topicHref}>
							{article.category.name}
						</BackLink>
						<PageHeader
							actions={
								canModerate ? (
									<ArticleModeration
										number={article.number}
										status={article.status}
									/>
								) : undefined
							}
							className="pb-0"
							description={
								<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
									<span className="inline-flex items-center gap-2 text-foreground">
										<PersonAvatar className="size-5" person={article.author} />
										{article.author.name}
										<PlayerRole steamId={article.author.steamId} />
										<CareerLevelChip
											level={article.author.level}
											rebirths={article.author.rebirths}
										/>
									</span>
									<span>
										Updated <RelativeTime date={article.editedAt} />
									</span>
									<span className="inline-flex items-center gap-1">
										<EyeIcon className="size-3.5" />{" "}
										<Num value={article.views} />{" "}
										{article.views === 1 ? "view" : "views"}
									</span>
								</span>
							}
							title={article.title}
						/>
					</div>
					{article.status === "pending" ? (
						<Alert>
							<AlertCircleIcon />
							<AlertTitle>
								This article is under review and is not visible to the public.
							</AlertTitle>
							<AlertDescription>
								Articles submitted by players must go through a review by the
								moderation team before they appear in the help center.
							</AlertDescription>
						</Alert>
					) : null}
					{article.status === "rejected" ? (
						<Alert variant="destructive">
							<XCircleIcon />
							<AlertTitle>
								This article has been deleted and is not visible to the public.
							</AlertTitle>
						</Alert>
					) : null}
					<Prose className="text-[15px]" html={article.html} />
					{article.status === "published" ? (
						<ArticleVote
							initialMyVote={myVote}
							initialVotes={votes}
							number={article.number}
						/>
					) : null}
					{next ? (
						<Link
							className="flex items-center justify-between gap-3 rounded-2xl bg-card p-4 transition-colors hover:bg-muted"
							href={`/help/article/${next.number}` as Route}
						>
							<div className="min-w-0">
								<div className="text-muted-foreground text-xs">
									Next article · {next.category}
								</div>
								<div className="truncate font-medium">{next.title}</div>
							</div>
							<ArrowRightIcon className="size-4 shrink-0" />
						</Link>
					) : null}
				</article>
				<aside className="space-y-6 text-sm lg:pt-8">
					{relatedTopics.length > 0 ? (
						<SideList
							items={relatedTopics.map((t) => ({
								href: `/help/topics/${t.id}` as Route,
								key: t.id,
								label: t.name,
							}))}
							title="Topics"
						/>
					) : null}
					{related.length > 0 ? (
						<SideList
							items={related.map((r) => ({
								href: `/help/article/${r.number}` as Route,
								key: String(r.number),
								label: r.title,
							}))}
							title="Related articles"
						/>
					) : null}
					<div className="space-y-3 rounded-2xl bg-card p-4">
						<h2 className={SIDE_TITLE}>Still need help?</h2>
						<p className="text-muted-foreground">
							Open a ticket and staff will get back to you.
						</p>
						<Button
							nativeButton={false}
							render={<Link href="/tickets/new" />}
							size="sm"
							variant="outline"
						>
							<LifeBuoyIcon /> Open a ticket
						</Button>
					</div>
				</aside>
			</div>
		</PageContainer>
	);
}

/** A titled list of links in the side column. */
function SideList({
	title,
	items,
}: {
	title: string;
	items: { href: Route; key: string; label: string }[];
}) {
	return (
		<div className="space-y-3">
			<h2 className={SIDE_TITLE}>{title}</h2>
			<ul className="space-y-2">
				{items.map((item) => (
					<li key={item.key}>
						<Link
							className="text-muted-foreground hover:text-foreground"
							href={item.href}
						>
							{item.label}
						</Link>
					</li>
				))}
			</ul>
		</div>
	);
}
