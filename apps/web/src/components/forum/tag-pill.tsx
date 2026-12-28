import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { TAP_LINE } from "@/lib/tap-area";

import { hexColor } from "./author-chip";
import type { CategoryLite } from "./types";

export const categoryHref = (id: string) => `/forum/category/${id}` as Route;

/**
 * The colour of a tag's dot, mixed with the text colour: staff pick any
 * colour, also near black or white, and it must show on both themes.
 */
export const tagDotColor = (hex: string | null | undefined) => {
	const color = hexColor(hex);
	return color
		? `color-mix(in oklab, ${color} 65%, var(--foreground))`
		: undefined;
};

export function TagPill({
	tag,
	className,
}: {
	tag: CategoryLite;
	className?: string;
}) {
	return (
		<Link
			className={cn(
				"inline-flex h-5 items-center gap-1 rounded-full bg-tint px-2 text-[11px] text-muted-foreground lowercase transition-colors hover:bg-tint-strong hover:text-foreground",
				TAP_LINE,
				className
			)}
			href={categoryHref(tag.id)}
			prefetch={false}
		>
			<span
				aria-hidden
				className="size-1.5 rounded-full bg-muted-foreground"
				style={{ backgroundColor: tagDotColor(tag.color) }}
			/>
			{tag.name}
		</Link>
	);
}
