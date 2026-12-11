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
import { formatNumber } from "@/lib/format";
import { parseRouteNumber } from "@/lib/route-params";

export const metadata: Metadata = { title: "Help Center" };

export default async function HelpArticlePage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const { number } = await params;
	const n = parseRouteNumber(number);
	if (n === null) {
		notFound();
	}
	const res = await load<HelpArticleView>(`/api/support/help/articles/${n}`);
	if (!res.ok) {
		notFound();
	}
	const { article, next, related, relatedTopics, votes, myVote, canModerate } =
		res.data;
	const topicHref = `/help/topics/${article.category.id ?? "general"}` as Route;
	return (
		<PageContainer>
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
									</span>
									<span>
										Updated <RelativeTime date={article.editedAt} />
									</span>
									<span className="inline-flex items-center gap-1">
										<EyeIcon className="size-3.5" />{" "}
										{formatNumber(article.views)}{" "}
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
