"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";

/**
 * "Previous  2 / 5  Next" under a table of numbered server pages
 * (`page` and `pages` from the response, 1-based).
 */
export function Pager({
	className,
	page,
	pages,
	onPage,
}: {
	className?: string;
	onPage: (page: number) => void;
	page: number;
	pages: number;
}) {
	return (
		<div
			className={cn("flex items-center justify-end gap-2 text-sm", className)}
		>
			<Button
				disabled={page <= 1}
				onClick={() => onPage(page - 1)}
				size="sm"
				variant="outline"
			>
				Previous
			</Button>
			<span className="text-muted-foreground">
				{page} / {pages}
			</span>
			<Button
				disabled={page >= pages}
				onClick={() => onPage(page + 1)}
				size="sm"
				variant="outline"
			>
				Next
			</Button>
		</div>
	);
}
