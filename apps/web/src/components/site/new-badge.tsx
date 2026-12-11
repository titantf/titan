"use client";

import { cn } from "@hype/ui/lib/utils";

import { useNewBadge } from "@/hooks/use-new-badge";
import type { NewBadgeId } from "@/lib/new-badges/registry";

/** The site's "New" pill: the brand fill of the unread count, in words. */
const PILL =
	"inline-flex h-4 shrink-0 items-center rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground uppercase leading-none tracking-[0.06em]";
/** A mark on an icon, where there is no room for the word. */
const DOT = "block size-2.5 rounded-full bg-brand";

/**
 * A "New" badge. It shows until the viewer opens the badge's section, then
 * never again (useNewBadge). Every "New" badge of the site is drawn by this
 * component, so they all behave the same.
 * `pill` is the word in the site's badge, `dot` a mark for an icon, and
 * `plain` only the word: the caller's class is the whole look (a themed card).
 */
export function NewBadge({
	className,
	id,
	look = "pill",
}: {
	className?: string;
	id: NewBadgeId;
	look?: "dot" | "pill" | "plain";
}) {
	const shows = useNewBadge(id);
	if (!shows) {
		return null;
	}
	if (look === "dot") {
		// The row names the badge in words; the dot is for the eye.
		return (
			<span
				aria-hidden="true"
				className={cn(DOT, className)}
				data-new-badge={id}
			/>
		);
	}
	return (
		<span
			className={cn(look === "pill" && PILL, className)}
			data-new-badge={id}
		>
			New
		</span>
	);
}
