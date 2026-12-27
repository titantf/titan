"use client";

import type { CollectionSort } from "@hype/contracts/workshop-social";
import { OptionSelect } from "@hype/ui/components/option-select";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

import { RememberedReset } from "@/components/site/remembered-list";
import { SearchField, useTypedSearch } from "@/components/site/search-field";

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
	const go = (mutate: (next: URLSearchParams) => void) => {
		const next = new URLSearchParams(params.toString());
		mutate(next);
		next.delete("page");
		const qs = next.toString();
		return `${pathname}${qs ? `?${qs}` : ""}` as Route;
	};
	const typed = useTypedSearch(params.get("search") ?? "", (text) =>
		startTransition(() => {
			// The search follows the typing, so it does not fill the history.
			router.replace(
				go((next) => {
					if (text) {
						next.set("search", text);
					} else {
						next.delete("search");
					}
				}),
				{ scroll: false }
			);
		})
	);
	return (
		<div className="flex flex-wrap items-center gap-2">
			<SearchField
				{...typed}
				className="min-w-48 flex-1"
				label="Search collections"
				maxLength={100}
				pending={pending}
				placeholder="Search collections"
			/>
			<OptionSelect
				aria-label="Sort"
				className="w-44"
				onValueChange={(sort) =>
					startTransition(() => {
						router.push(
							go((next) => {
								next.set("sort", sort);
							})
						);
					})
				}
				options={COLLECTION_SORT_OPTIONS}
				value={params.get("sort") ?? "top"}
			/>
			<RememberedReset />
		</div>
	);
}
