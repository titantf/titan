import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { hexColor } from "./author-chip";
import type { CategoryLite } from "./types";

export const categoryHref = (id: string) => `/forum/category/${id}` as Route;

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
				"bg-tint text-muted-foreground hover:bg-tint-strong hover:text-foreground inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] lowercase transition-colors",
				className
			)}
			href={categoryHref(tag.id)}
			prefetch={false}
		>
			<span
				aria-hidden
				className="bg-muted-foreground size-1.5 rounded-full"
				style={{ backgroundColor: hexColor(tag.color) }}
			/>
			{tag.name}
		</Link>
	);
}
