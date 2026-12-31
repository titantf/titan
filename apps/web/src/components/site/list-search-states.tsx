import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Route } from "next";
import Link from "next/link";

/**
 * "3 patch notes match “medic”" ("1 patch note matches") above a searched list, with a way back to the
 * whole list. Renders nothing without a query.
 */
export function SearchSummary({
	query,
	count,
	noun,
	clearHref,
}: {
	query: string;
	count: number;
	/** Singular and plural, e.g. ["post", "posts"]. */
	noun: readonly [string, string];
	clearHref: Route;
}) {
	if (!query.trim()) {
		return null;
	}
	return (
		<p
			aria-live="polite"
			className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-sm"
			role="status"
		>
			<span>
				{count} {count === 1 ? `${noun[0]} matches` : `${noun[1]} match`} “
				{query.trim()}”
			</span>
			<Link
				className="underline underline-offset-4 hover:text-foreground"
				href={clearHref}
			>
				Show all
			</Link>
		</p>
	);
}

/**
 * The empty state of a search or filter that found nothing. Without words
 * (`query` empty) it speaks of the filters.
 */
export function NoMatches({
	query,
	what,
	clearHref,
	clearLabel = `Show all ${what}`,
}: {
	query: string;
	/** Plural, e.g. "patch notes". */
	what: string;
	/** The list with no search and no filters. */
	clearHref: Route;
	/** For a link that is not to the whole list. */
	clearLabel?: string;
}) {
	const words = query.trim();
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>
					{words
						? `No ${what} match “${words}”`
						: `No ${what} match these filters`}
				</EmptyTitle>
				<EmptyDescription>
					{words
						? "Try fewer or shorter words: every word has to appear somewhere."
						: "Try another filter, or show everything."}
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button
					nativeButton={false}
					render={<Link href={clearHref} />}
					size="sm"
					variant="outline"
				>
					{clearLabel}
				</Button>
			</EmptyContent>
		</Empty>
	);
}
