import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	EyeIcon,
	PencilIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { Prose } from "@/components/site/prose";
import { AuthorAvatar, AuthorLine } from "./author";
import { fmtDate } from "./content-cards";
import { LikeButton } from "./like-button";
import type { AuthorSummary } from "./types";
import { ViewCount } from "./view-count";

/** Shared layout for blog posts and patch notes. */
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
	if (banner) {
		// The hero is a CSS background (invisible to the preload scanner):
		// announce it so the LCP image starts with the HTML.
		preload(banner, { as: "image", fetchPriority: "high" });
	}
	return (
		<article className="space-y-5">
			<header
				className="bg-muted relative overflow-hidden rounded-xl border bg-cover bg-center"
				style={
					banner
						? { backgroundImage: `url(${JSON.stringify(banner)})` }
						: undefined
				}
			>
				<div className="from-background via-background/80 to-background/20 bg-gradient-to-t px-5 pt-24 pb-5">
					<h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
					<p className="text-muted-foreground mt-1 text-sm">
						{fmtDate(publishedAt)}
					</p>
				</div>
			</header>
			{visible ? null : (
				<Alert>
					<AlertDescription>{draftLabel}</AlertDescription>
				</Alert>
			)}
			<div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
				<div className="flex items-center gap-2">
					{author ? (
						<>
							<AuthorAvatar author={author} size="sm" />
							<span className="text-muted-foreground text-sm">by</span>
							<AuthorLine author={author} showLevel={false} />
						</>
					) : null}
				</div>
				<div className="text-muted-foreground flex items-center gap-3 text-xs">
					<span className="inline-flex items-center gap-1">
						<EyeIcon className="size-3.5" />
						<span className="font-mono tabular-nums">
							{viewEndpoint ? (
								<ViewCount endpoint={viewEndpoint} initial={viewCount} />
							) : (
								viewCount.toLocaleString()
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
			className="hover:bg-muted/40 flex items-center gap-3 rounded-lg border p-2 transition-colors"
			href={href}
		>
			<div
				className="bg-muted size-14 shrink-0 rounded-md bg-cover bg-center"
				style={
					banner
						? { backgroundImage: `url(${JSON.stringify(banner)})` }
						: undefined
				}
			/>
			<div className="min-w-0">
				<p className="text-muted-foreground text-xs">{kicker}</p>
				<p className="truncate text-sm font-medium">{title}</p>
			</div>
		</Link>
	);
}
