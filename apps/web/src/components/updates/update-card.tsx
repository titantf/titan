import type { UpdateCard as Card } from "@hype/contracts/updates";
import { type UpdateType, updateLabel } from "@hype/contracts/updates-limits";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import { Highlight } from "@/components/site/highlight";
import { NewHere } from "@/components/site/section-visit";
import { bannerSrc } from "@/lib/art-src";
import { formatDayUtc } from "@/lib/format";

import { CoverImage } from "./cover-image";
import { DateStub } from "./date-stub";
import "@/updates.css";

/** Pixels across a card's cover on a sharp screen (updates.css has its size). */
const COVER_PX = 512;
const MAJOR_COVER_PX = 1024;

/**
 * The class that gives an element its colour (updates.css): a label, the blog
 * and the events have their own, every other update the same one.
 */
export const kindClass = (type: UpdateType) =>
	type === "blog" || type === "event" || updateLabel(type)
		? `upd-k-${type}`
		: "upd-k-update";

/** The update's label as a filled tag; nothing when it has none. */
export function LabelChip({
	type,
	className,
}: {
	type: UpdateType;
	className?: string;
}) {
	const label = updateLabel(type);
	return label ? (
		<span className={cn("upd-tag", kindClass(type), className)}>{label}</span>
	) : null;
}

/** The Major mark of seasons, holiday events and big launches. */
export function MajorBadge({ className }: { className?: string }) {
	return <span className={cn("upd-major", className)}>Major</span>;
}

/**
 * One entry on the timeline: a date stub in its colour, the label if it has one,
 * the title, the one-line summary and, when the entry has one, its cover.
 * Most of the Steam history has no picture, so this card is built to be
 * complete without one. A Major entry is the larger, coloured card. The day
 * is the hub's (UTC, as its years); a blog post has the viewer's, as on its
 * own page.
 */
export function UpdateCard({
	item,
	priority = false,
	words = [],
	showYear = false,
}: {
	item: Card;
	/** First cards of the page: the cover loads eagerly. */
	priority?: boolean;
	/** Search: the words to mark. */
	words?: readonly string[];
	/** Search results have no year headings: the stub shows the year. */
	showYear?: boolean;
}) {
	const { major } = item;
	const post = item.href.startsWith("/blog/");
	return (
		<Link
			className={cn("upd-card group", kindClass(item.type))}
			data-major={major ? "" : undefined}
			href={item.href as Route}
		>
			<DateStub date={item.date} local={post} showYear={showYear} />
			<div
				className={cn(
					"min-w-0 space-y-1.5 p-3.5 sm:p-4",
					major && "space-y-2 py-4 sm:py-5"
				)}
			>
				<div className="flex flex-wrap items-center gap-1.5">
					{major ? <MajorBadge /> : null}
					<LabelChip type={item.type} />
					{/* Its label says "New" already. */}
					{item.type === "new" ? null : <NewHere id={item.id} />}
					{post ? (
						<ViewerDate
							at={item.date}
							className="text-muted-foreground text-xs"
						/>
					) : (
						<time
							className="text-muted-foreground text-xs"
							dateTime={item.date}
						>
							{formatDayUtc(item.date)}
						</time>
					)}
				</div>
				<h3
					className={cn(
						"text-pretty break-words group-hover:underline group-hover:underline-offset-4",
						major
							? "font-display font-extrabold text-[clamp(1.375rem,3.2vw,1.875rem)] uppercase leading-[0.98]"
							: "font-semibold text-[15px] leading-snug sm:text-base"
					)}
				>
					<Highlight text={item.title} words={words} />
				</h3>
				<p
					className={cn(
						"break-words text-muted-foreground text-sm",
						major ? "line-clamp-3 text-foreground/80" : "line-clamp-2"
					)}
				>
					<Highlight text={item.summary} words={words} />
				</p>
			</div>
			{item.cover ? (
				<CoverImage
					alt={item.cover.alt}
					className="upd-card-cover text-transparent"
					height={major ? 240 : 160}
					priority={priority}
					src={bannerSrc(item.cover.url, major ? MAJOR_COVER_PX : COVER_PX)}
					width={major ? 360 : 240}
				/>
			) : null}
		</Link>
	);
}
