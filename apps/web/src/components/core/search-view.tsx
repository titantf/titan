"use client";

import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SEARCH_MAX, SEARCH_MIN } from "@/components/core/site-search";
import { RecentPlayersCard } from "./recent-players";
import { SearchResultBody } from "./search-result";
import { useDebouncedQuery, useSiteSearch } from "./use-site-search";

export function SearchView({ initialQuery }: { initialQuery: string }) {
	const router = useRouter();
	const pathname = usePathname();
	const [value, setValue] = useState(initialQuery);
	const query = useDebouncedQuery(value);
	const search = useSiteSearch(query);

	// The address keeps the words, so a result's Back lands on the same list.
	useEffect(() => {
		const qs = query ? `?q=${encodeURIComponent(query)}` : "";
		router.replace(`${pathname}${qs}` as Route, { scroll: false });
	}, [query, pathname, router]);

	return (
		<div className="space-y-4">
			<div className="relative">
				<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					aria-label="Search"
					autoFocus
					className="h-10 pl-8"
					maxLength={SEARCH_MAX}
					onChange={(e) => setValue(e.target.value)}
					placeholder="Search players, servers, items…"
					value={value}
				/>
			</div>
			{search.ready ? null : (
				<p className="text-muted-foreground text-sm">
					Type at least {SEARCH_MIN} characters.
				</p>
			)}
			{value.trim() ? null : <RecentPlayersCard />}
			{search.isPending ? (
				<div className="grid gap-3 md:grid-cols-2">
					<Skeleton className="h-40" />
					<Skeleton className="h-40" />
				</div>
			) : null}
			{search.isSuccess && search.total === 0 ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No results</EmptyTitle>
						<EmptyDescription>Nothing matches “{query}”.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			{search.total > 0 ? (
				<div className="grid gap-3 md:grid-cols-2">
					{search.sections.map((section) => (
						<Card key={section.key} size="sm">
							<CardHeader>
								<CardTitle>{section.title}</CardTitle>
							</CardHeader>
							<CardContent className="space-y-1">
								{section.items.map((item) => (
									<Link
										className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted"
										href={item.href as Route}
										key={`${section.key}-${item.id}`}
									>
										<SearchResultBody
											item={item}
											titleClassName="font-medium text-sm"
										/>
									</Link>
								))}
							</CardContent>
						</Card>
					))}
				</div>
			) : null}
		</div>
	);
}
