import type { UpdateCard as Card } from "@hype/contracts/updates";
import {
	UPDATE_TYPE_LABEL,
	type UpdateType,
} from "@hype/contracts/updates-limits";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { Highlight } from "@/components/site/highlight";
import { formatDayUtc } from "@/lib/format";

import { CoverImage } from "./cover-image";

/** The class that gives an element its kind's colour (updates.css). */
export const kindClass = (type: UpdateType) => `upd-k-${type}`;

/** The entry's kind as a filled tag in its fixed colour. */
export function TypeChip({
	type,
	className,
}: {
	type: UpdateType;
	className?: string;
}) {
	return (
		<span className={cn("upd-tag", kindClass(type), className)}>
			{UPDATE_TYPE_LABEL[type]}
		</span>
	);
}

/** The Major mark of seasons, holiday events and big launches. */
export function MajorBadge({ className }: { className?: string }) {
	return <span className={cn("upd-major", className)}>Major</span>;
}

// Same clock as `formatDayUtc` (UTC, as on the server), split for the stub.
const DAY = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	timeZone: "UTC",
});
const MONTH = new Intl.DateTimeFormat("en-US", {
	month: "short",
	timeZone: "UTC",
});
const YEAR = new Intl.DateTimeFormat("en-US", {
	timeZone: "UTC",
	year: "numeric",
});

/** Day, month and year of an entry, large day first. */
function DateStub({ date, showYear }: { date: string; showYear: boolean }) {
	const d = new Date(date);
	return (
		<div aria-hidden className="upd-stub">
			<span className="upd-stub-day">{DAY.format(d)}</span>
			<span className="upd-stub-month">{MONTH.format(d)}</span>
			{showYear ? (
				<span className="upd-stub-year">{YEAR.format(d)}</span>
			) : null}
		</div>
	);
}

/**
 * One entry on the timeline: a date stub in the kind's colour, the type tag,
 * the title, the one-line summary and, when the entry has one, its cover.
 * Most of the Steam history has no picture, so this card is built to be
 * complete without one. A Major entry is the larger, coloured card.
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
	return (
		<Link
			className={cn("upd-card group", kindClass(item.type))}
			data-major={major ? "" : undefined}
			href={item.href as Route}
		>
			<DateStub date={item.date} showYear={showYear} />
			<div
				className={cn(
					"min-w-0 space-y-1.5 p-3.5 sm:p-4",
					major && "space-y-2 py-4 sm:py-5"
				)}
			>
				<div className="flex flex-wrap items-center gap-1.5">
					{major ? <MajorBadge /> : null}
					<TypeChip type={item.type} />
					<time className="text-muted-foreground text-xs" dateTime={item.date}>
						{formatDayUtc(item.date)}
					</time>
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
					src={item.cover.url}
					width={major ? 360 : 240}
				/>
			) : null}
		</Link>
	);
}
