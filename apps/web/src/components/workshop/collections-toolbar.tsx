"use client";

import type { CollectionSort } from "@hype/contracts/workshop-social";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { SearchIcon } from "lucide-react";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export const COLLECTION_SORT_OPTIONS: {
	label: string;
	value: CollectionSort;
}[] = [
	{ label: "Top", value: "top" },
	{ label: "New", value: "new" },
	{ label: "Most favourited", value: "favourites" },
];

/**
 * Search box and sort select of /workshop/collections. The state lives in
 * the URL; the page passes its query string (no `useSearchParams()`, which
 * needs a Suspense boundary that React reveals late above the grid).
 */
export function CollectionsToolbar({ query }: { query: string }) {
	const router = useRouter();
	const pathname = usePathname();
	const params = new URLSearchParams(query);
	const [pending, startTransition] = useTransition();
	const [search, setSearch] = useState(params.get("search") ?? "");
	const push = (mutate: (next: URLSearchParams) => void) => {
		const next = new URLSearchParams(params.toString());
		mutate(next);
		next.delete("page");
		const qs = next.toString();
		startTransition(() => {
			router.push(`${pathname}${qs ? `?${qs}` : ""}` as Route);
		});
	};
	return (
		<div className="flex flex-wrap items-center gap-2">
			<form
				className="flex min-w-48 flex-1 gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					push((next) => {
						if (search.trim()) {
							next.set("search", search.trim());
						} else {
							next.delete("search");
						}
					});
				}}
			>
				<Input
					aria-label="Search collections"
					maxLength={100}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search collections"
					value={search}
				/>
				<Button aria-label="Search" size="icon" type="submit" variant="outline">
					<SearchIcon />
				</Button>
			</form>
			<NativeSelect
				aria-label="Sort"
				className="w-44"
				onChange={(e) =>
					push((next) => {
						next.set("sort", e.target.value);
					})
				}
				value={params.get("sort") ?? "top"}
			>
				{COLLECTION_SORT_OPTIONS.map((s) => (
					<option key={s.value} value={s.value}>
						{s.label}
					</option>
				))}
			</NativeSelect>
			{pending ? (
				<span className="text-muted-foreground text-xs" role="status">
					Loading
				</span>
			) : null}
		</div>
	);
}
