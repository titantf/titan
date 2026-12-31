"use client";

import { cn } from "@hype/ui/lib/utils";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { FileTextIcon, HashIcon, TextIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { searchStatus } from "@/components/core/search-status";
import { docsSearchKey, searchDocs } from "@/lib/docs/search-client";
import { type DocsSearchHit, normalizeSearchQuery } from "@/lib/docs/shared";

/** How long typing must pause before the search is asked (ms). */
const TYPING_PAUSE = 160;

/** `value`, once it has stopped changing for `TYPING_PAUSE`. */
function useSettled(value: string): string {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setSettled(value), TYPING_PAUSE);
		return () => clearTimeout(timer);
	}, [value]);
	return settled;
}

const HIT_ICONS = {
	heading: HashIcon,
	page: FileTextIcon,
	text: TextIcon,
} as const;

/**
 * What the docs search found for `query`, in place of the menu while the
 * visitor types: pages first, each followed by its headings and sentences
 * that matched. Every hit is a link to that spot.
 */
export function DocsSearchResults({
	onNavigate,
	query,
}: {
	onNavigate?: () => void;
	query: string;
}) {
	const term = useSettled(normalizeSearchQuery(query));
	const search = useQuery({
		enabled: term.length > 0,
		placeholderData: keepPreviousData,
		queryFn: ({ signal }) => searchDocs(term, signal),
		queryKey: docsSearchKey(term),
		staleTime: 5 * 60_000,
	});
	const said = search.isError
		? "The search is not answering right now."
		: searchStatus(search.data?.length ?? null);
	return (
		<>
			{/* It stays while its text changes, or it is not read (#2172). */}
			<p className="sr-only" role="status">
				{said}
			</p>
			<DocsHits
				failed={search.isError}
				hits={search.data}
				onNavigate={onNavigate}
				term={term}
			/>
		</>
	);
}

/** The found places, or in words why there are none. */
export function DocsHits({
	failed,
	hits,
	onNavigate,
	term,
}: {
	failed: boolean;
	/** Missing until the first answer. */
	hits?: readonly DocsSearchHit[];
	onNavigate?: () => void;
	term: string;
}) {
	if (failed) {
		return (
			<p className="px-3 py-4 text-muted-foreground text-sm">
				The search is not answering right now. Try again in a moment.
			</p>
		);
	}
	if (!hits) {
		return (
			<p className="px-3 py-4 text-muted-foreground text-sm">
				Searching the docs
			</p>
		);
	}
	if (hits.length === 0) {
		return (
			<p className="px-3 py-4 text-muted-foreground text-sm">
				Nothing in the docs matches "{term}". Try another word, such as a
				command or a feature name.
			</p>
		);
	}
	return (
		<ul aria-label="Search results" className="space-y-0.5 pt-2">
			{hits.map((hit) => {
				const Icon = HIT_ICONS[hit.type];
				const page = hit.type === "page";
				return (
					<li key={hit.id}>
						<Link
							className={cn(
								"flex pointer-coarse:min-h-[44px] items-start gap-3 rounded-2xl px-3 py-2 pointer-coarse:py-[12px] outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
								page
									? "font-semibold text-[15px]"
									: "pl-6 text-muted-foreground text-sm hover:text-foreground"
							)}
							href={hit.url as Route}
							onClick={onNavigate}
						>
							<Icon
								aria-hidden="true"
								className={cn(
									"mt-0.5 shrink-0",
									page ? "size-[18px]" : "size-4 opacity-70"
								)}
							/>
							<span className="line-clamp-2 min-w-0">{hit.content}</span>
						</Link>
					</li>
				);
			})}
		</ul>
	);
}
