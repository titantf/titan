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
import { ViewerDate } from "@/components/core/viewer-date";
import { DetailHero } from "@/components/site/detail-hero";
import { Prose } from "@/components/site/prose";
import { AuthorAvatar, AuthorLine } from "@/components/social/author";
import { Comments } from "@/components/social/comments";
import { LikeButton } from "@/components/social/like-button";
import { POST_BLEED } from "@/components/social/post-inset";
import type { AuthorSummary } from "@/components/social/types";
import { kindClass, TypeChip } from "@/components/updates/update-card";
import { formatNumber } from "@/lib/format";
import { fmtDate } from "./content-cards";
import { ViewCount } from "./view-count";

/**
 * Shared layout for blog posts and patch notes: the shared detail hero in
 * the kind's colour (banner behind the title, date and author under it).
 */
export function ContentDetail({
	kind,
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
	kind: "blog" | "patch";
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
				accentClass={kindClass(kind)}
				art={banner || null}
				chips={<TypeChip type={kind} />}
				meta={
					<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
						{kind === "blog" ? (
							<ViewerDate
								at={publishedAt}
								className="upd-hero-date font-semibold"
							/>
						) : (
							<time
								className="upd-hero-date font-semibold"
								dateTime={publishedAt}
							>
								{fmtDate(publishedAt)}
							</time>
						)}
						{author ? (
							<>
								<span aria-hidden className="text-muted-foreground">
									·
								</span>
								<AuthorAvatar author={author} size="sm" />
								<span className="text-muted-foreground">by</span>
								<AuthorLine author={author} />
							</>
						) : null}
					</div>
				}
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
					<LikeButton
						endpoint={`/api/social/posts/${feedPostId}/like`}
						initialCount={likeCount}
						initialLiked={liked}
						size="lg"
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
					<Comments
						closed={kind === "patch"}
						layout="page"
						postAuthor={author}
						postId={feedPostId}
					/>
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
