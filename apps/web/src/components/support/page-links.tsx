import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

/** "Page x of y · Previous · Next" for numbered (`PageResult`) server pages. */
export function PageLinks({
	page,
	pages,
	pathname,
	query = {},
}: {
	page: number;
	pages: number;
	pathname: Route;
	/** Extra query params kept on every link (filters, search). */
	query?: Record<string, string | undefined>;
}) {
	if (pages <= 1) {
		return null;
	}
	const link = (target: number, label: string) => (
		<Link
			className={buttonVariants({ size: "sm", variant: "outline" })}
			href={{ pathname, query: { ...query, page: target } }}
		>
			{label}
		</Link>
	);
	return (
		<div className="flex items-center justify-end gap-2 text-sm">
			<span className="text-muted-foreground">
				Page {page} of {pages}
			</span>
			{page > 1 ? link(page - 1, "Previous") : null}
			{page < pages ? link(page + 1, "Next") : null}
		</div>
	);
}

/** `?page=` search param → page number ≥ 1. */
export const pageParam = (raw: string | undefined) =>
	Math.max(1, Number.parseInt(raw ?? "1", 10) || 1);
