import { cn } from "@hype/ui/lib/utils";
import { ArrowUpRightIcon } from "lucide-react";

import {
	displayHost,
	externalHref,
	storedPicture,
	trimExcerpt,
} from "./news-logic";
import type { NewsItem } from "./types";

/**
 * Every link to an outside item: a new tab that cannot reach back into the
 * site, no referrer, and no search credit for a link nobody on staff picked.
 */
export const OUTSIDE_LINK = {
	rel: "noopener noreferrer nofollow",
	target: "_blank",
} as const;

/**
 * The item a bot brought in, as a clipping: headline, a short excerpt, the
 * picture if there is one, and "Read on example.com". The whole clipping
 * opens the item. Text is drawn as text (React escapes it), never as HTML.
 */
export function NewsClipping({
	item,
	id,
	headingLevel = 2,
	className,
}: {
	item: Pick<NewsItem, "excerpt" | "link" | "picture" | "title">;
	/** Unique on the page: ties the link to its headline for screen readers. */
	id: string;
	headingLevel?: 2 | 3;
	className?: string;
}) {
	const host = displayHost(item.link);
	const href = externalHref(item.link);
	const picture = storedPicture(item.picture);
	const excerpt = trimExcerpt(item.excerpt);
	const Heading = headingLevel === 3 ? "h3" : "h2";
	const titleId = `${id}-headline`;
	return (
		<div className={cn("news-clip", className)}>
			<div className="flex items-start gap-3 px-3.5 pt-4 pb-3">
				<div className="min-w-0 flex-1">
					<Heading
						className="text-pretty font-bold text-[16px] leading-snug"
						id={titleId}
					>
						{item.title}
					</Heading>
					{excerpt ? (
						<p className="mt-1 line-clamp-3 text-(--news-soft) text-[14px] leading-snug">
							{excerpt}
						</p>
					) : null}
				</div>
				{picture ? (
					// biome-ignore lint/performance/noImgElement: a stored copy on the site's media storage
					<img
						alt=""
						className="h-[72px] w-24 shrink-0 rounded-md object-cover sm:h-24 sm:w-32"
						decoding="async"
						height={96}
						loading="lazy"
						src={picture}
						width={128}
					/>
				) : null}
			</div>
			<div className="news-clip-foot mx-3.5 flex min-h-10 items-center py-2 font-semibold text-sm">
				{href && host ? (
					<a
						aria-describedby={titleId}
						className="news-clip-link inline-flex min-w-0 items-center gap-1 hover:underline"
						href={href}
						{...OUTSIDE_LINK}
					>
						<ArrowUpRightIcon aria-hidden="true" className="size-4 shrink-0" />
						<span className="truncate">Read on {host}</span>
						<span className="sr-only"> (opens in a new tab)</span>
					</a>
				) : (
					<span className="font-normal text-(--news-soft)">
						This item has no link.
					</span>
				)}
			</div>
		</div>
	);
}
