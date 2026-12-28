"use client";

import type { ReactNode } from "react";

import { StackedFields } from "@/components/site/list-controls";
import { useListUrl } from "@/components/site/list-url";
import { PhoneFilters } from "./phone-filters";

/**
 * The URL filters of a list (ListFilter selects): in place on a computer, and
 * behind a Filters button in the shared bottom sheet on a phone. The count
 * on the button and "Clear filters" go by the given URL params, so the state
 * stays in the link and survives navigation.
 */
export function ListFilters({
	params: keys,
	needed = [],
	showLabel,
	children,
}: {
	/** The URL params the filters set, e.g. ["mode", "voice"]. */
	params: readonly string[];
	/** Params that "Clear filters" takes out too: they need one of these. */
	needed?: readonly string[];
	/** The sheet's close button, e.g. "Show parties". */
	showLabel: string;
	children: ReactNode;
}) {
	const { params, update } = useListUrl();
	const active = keys.filter((k) => params.get(k)).length;
	return (
		<>
			<PhoneFilters
				active={active}
				onClear={() =>
					update(Object.fromEntries([...keys, ...needed].map((k) => [k, null])))
				}
				showLabel={showLabel}
			>
				<StackedFields.Provider value>{children}</StackedFields.Provider>
			</PhoneFilters>
			<div className="hidden md:contents">{children}</div>
		</>
	);
}
