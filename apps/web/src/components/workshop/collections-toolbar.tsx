"use client";

import type { CollectionSort } from "@hype/contracts/workshop-social";
import { OptionSelect } from "@hype/ui/components/option-select";

import { RememberedReset } from "@/components/site/remembered-list";
import { SearchField, useTypedSearch } from "@/components/site/search-field";
import { changedHref, useWantedUrl } from "@/components/site/wanted-url";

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
	const { go, pending } = useWantedUrl();
	const params = new URLSearchParams(query);
	// The search follows the typing, so it does not fill the history.
	const typed = useTypedSearch(params.get("search") ?? "", (search) =>
		go((wanted) => changedHref(wanted, { search }))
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
					go((wanted) => changedHref(wanted, { sort }), {
						push: true,
						scroll: true,
					})
				}
				options={COLLECTION_SORT_OPTIONS}
				value={params.get("sort") ?? "top"}
			/>
			<RememberedReset />
		</div>
	);
}
