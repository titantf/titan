import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	EyeIcon,
	FileTextIcon,
	PencilIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DetailHero } from "@/components/site/detail-hero";
import { Prose } from "@/components/site/prose";
import { Comments } from "@/components/social/comments";
import { POST_BLEED } from "@/components/social/post-inset";
import type { AuthorSummary } from "@/components/social/types";
import { kindClass } from "@/components/updates/update-card";
import { formatNumber } from "@/lib/format";
import { ContentByline } from "./content-byline";
import { LivePostLike } from "./live-post-like";
import { ViewCount } from "./view-count";
import "@/updates.css";
import "@/updates-entry.css";

/**
 * The layout of a blog post: the shared detail hero in the blog's colour
 * (banner behind the title, date and author under it).
 */
export function ContentDetail({
	title,
	banner,
	publishedAt,
	visible,
	author,
	viewCount,
	viewEndpoint,
	meta,
	html,
	feedPostId,
	likeCount,
	liked,
	editHref,
	previous,
	next,
	related,
	draftLabel,
}: {
	title: string;
	banner: string;
	publishedAt: string;
	visible: boolean;
	author: AuthorSummary | null;
	viewCount: number;
	/** POST endpoint that records the reader's view after mount (published items). */
	viewEndpoint?: string;
	meta?: ReactNode;
	html: string;
	feedPostId: string | null;
	likeCount: number;
	liked: boolean;
	editHref?: Route;
	previous?: { href: Route; label: string } | null;
	next?: { href: Route; label: string } | null;
	related?: ReactNode;
	draftLabel: string;
}) {
	return (
		<article className="space-y-5">
			<DetailHero
				accentClass={kindClass("blog")}
				art={banner || null}
				chips={<span className="upd-tag upd-k-blog">Blog</span>}
				meta={<ContentByline author={author} publishedAt={publishedAt} />}
				title={title}
			/>
			{visible ? null : (
				<Alert>
					<AlertDescription>{draftLabel}</AlertDescription>
				</Alert>
			)}
			<div className="flex flex-wrap items-center justify-end gap-3">
				<div className="flex items-center gap-3 text-muted-foreground text-xs">
					<span className="inline-flex items-center gap-1">
						<EyeIcon className="size-3.5" />
						<span className="font-mono tabular-nums">
							{viewEndpoint ? (
								<ViewCount endpoint={viewEndpoint} initial={viewCount} />
							) : (
								formatNumber(viewCount)
							)}
						</span>
					</span>
					{meta}
					{editHref ? (
						<Button
							render={<Link href={editHref} />}
							size="xs"
							variant="outline"
						>
							<PencilIcon /> Edit
						</Button>
					) : null}
				</div>
			</div>
			{related}
			<Prose className="text-[15px]" html={html} />
			<div className="flex justify-center py-4">
				{feedPostId ? (
					<LivePostLike
						likeCount={likeCount}
						liked={liked}
						postId={feedPostId}
					/>
				) : null}
			</div>
			{previous || next ? (
				<nav className="flex items-center justify-between gap-3 border-t pt-3">
					{previous ? (
						<Button
							render={<Link href={previous.href} />}
							size="sm"
							variant="ghost"
						>
							<ChevronLeftIcon /> {previous.label}
						</Button>
					) : (
						<span />
					)}
					{next ? (
						<Button
							render={<Link href={next.href} />}
							size="sm"
							variant="ghost"
						>
							{next.label} <ChevronRightIcon />
						</Button>
					) : null}
				</nav>
			) : null}
			{/* The comments of the feed post behind the like button (#250). */}
			{feedPostId ? (
				<div className={cn(POST_BLEED, "[--post-bleed:1rem]")}>
					<Comments layout="page" postAuthor={author} postId={feedPostId} />
				</div>
			) : null}
		</article>
	);
}

/** Small linked card (blog ↔ patch). */
export function RelatedCard({
	href,
	kicker,
	title,
	banner,
}: {
	href: Route;
	kicker: string;
	title: string;
	banner: string;
}) {
	return (
		<Link
			className="flex items-center gap-3 rounded-lg bg-tint p-2 transition-colors hover:bg-tint-strong"
			href={href}
		>
			{banner ? (
				<div
					className="size-14 shrink-0 rounded-md bg-center bg-cover bg-muted"
					style={{ backgroundImage: `url(${JSON.stringify(banner)})` }}
				/>
			) : (
				<div className="flex size-14 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
					<FileTextIcon aria-hidden className="size-6" />
				</div>
			)}
			<div className="min-w-0">
				<p className="text-muted-foreground text-xs">{kicker}</p>
				<p className="truncate font-medium text-sm">{title}</p>
			</div>
		</Link>
	);
}
