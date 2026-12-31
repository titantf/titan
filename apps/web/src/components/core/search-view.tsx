"use client";

import { opensNewTab } from "@hype/contracts/own-site";
import { Button } from "@hype/ui/components/button";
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
import { useEffect, useRef, useState } from "react";

import { SEARCH_MAX } from "@/components/core/site-search";
import { searchHint } from "@/lib/search-hint";
import { revealSetting } from "@/lib/settings-reveal";
import type { FoundItem } from "@/lib/site-results";

import { HELP_URL } from "./docs-link";
import { RecentPlayersCard } from "./recent-players";
import { SearchResultBody } from "./search-result";
import { missedText, SearchStatus } from "./search-status";
import { useSiteSearch } from "./use-site-search";

const ROW = "flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted";

function ResultLink({ group, item }: { group: string; item: FoundItem }) {
	const body = (
		<SearchResultBody
			group={group}
			item={item}
			titleClassName="font-medium text-sm"
		/>
	);
	if (item.external) {
		const away = opensNewTab(item.href);
		return (
			<a
				className={ROW}
				href={item.href}
				rel={away ? "noopener" : undefined}
				target={away ? "_blank" : undefined}
			>
				{body}
			</a>
		);
	}
	const { reveal } = item;
	return (
		<Link
			className={ROW}
			href={item.href as Route}
			onClick={reveal ? () => revealSetting(reveal) : undefined}
		>
			{body}
		</Link>
	);
}

export function SearchView({ initialQuery }: { initialQuery: string }) {
	const router = useRouter();
	const pathname = usePathname();
	const [value, setValue] = useState(initialQuery);
	const { failed, groups, missed, nothing, retry, retrying, searching, words } =
		useSiteSearch(value);

	// A link to other words (the search menu's "See all results", Back) while
	// the page is open. The words this page put in the address come back too.
	const written = useRef(initialQuery);
	useEffect(() => {
		if (initialQuery !== written.current) {
			written.current = initialQuery;
			setValue(initialQuery);
		}
	}, [initialQuery]);

	// The address keeps the words, so a result's Back lands on the same list.
	useEffect(() => {
		written.current = words;
		const qs = words ? `?q=${encodeURIComponent(words)}` : "";
		router.replace(`${pathname}${qs}` as Route, { scroll: false });
	}, [words, pathname, router]);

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
					placeholder="Search the whole site…"
					value={value}
				/>
			</div>
			<SearchStatus
				failed={failed}
				groups={groups}
				missed={missed}
				searching={searching}
				typed={value.trim() !== ""}
			/>
			{value.trim() ? null : <RecentPlayersCard />}
			{failed || missed.length > 0 ? (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					<p className="text-muted-foreground text-sm">
						{failed
							? "Only pages and settings are listed: the search is not answering right now."
							: missedText(missed)}
					</p>
					<Button
						disabled={retrying}
						onClick={retry}
						size="sm"
						variant="outline"
					>
						Try again
					</Button>
				</div>
			) : null}
			{nothing ? (
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>No results</EmptyTitle>
						<EmptyDescription>
							Nothing matches “{value.trim()}”. {searchHint(value)}
						</EmptyDescription>
						<EmptyDescription>
							Still stuck? Read the <a href={HELP_URL}>help pages</a> or ask{" "}
							<Link href="/support">Support</Link>.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			{groups.length > 0 || searching ? (
				<div className="grid gap-3 md:grid-cols-2">
					{groups.map((group) => (
						<Card key={group.key} size="sm">
							<CardHeader>
								<CardTitle>{group.title}</CardTitle>
							</CardHeader>
							<CardContent className="space-y-1">
								{group.items.map((item) => (
									<ResultLink
										group={group.key}
										item={item}
										key={`${group.key}-${item.id}`}
									/>
								))}
							</CardContent>
						</Card>
					))}
					{searching ? (
						<>
							<Skeleton className="h-40" />
							<Skeleton className="h-40" />
						</>
					) : null}
				</div>
			) : null}
		</div>
	);
}
