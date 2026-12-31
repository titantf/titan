"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef } from "react";

import {
	addressList,
	useAddressMemory,
} from "@/components/site/address-memory";
import { useWantedUrl, wantedUrl } from "@/components/site/wanted-url";

import { filterHref, memoryOf } from "./filter-memory";
import { offerReset } from "./filter-resets";

/** For the pages whose tabs switch in place. */
export const IN_PLACE = { inPlace: true } as const;

export interface FilterMemory {
	/** A filter, sort or view differs from the default. */
	changed: boolean;
	/** The filters are settled: the saved ones, if any, are in the address. */
	ready: boolean;
	reset: () => void;
	/** This browser's saved filters are on, not ones picked on this visit. */
	restored: boolean;
}

/** The filters are read in the browser: no trip to the server for them. */
const replaceAddress = (href: string) =>
	window.history.replaceState(null, "", href);

/**
 * Filters kept in the address bar, so a filtered staff list can be shared,
 * reloaded and reached with the back button. Values equal to the default are
 * left out of the address. Changing any filter drops an old `page` param,
 * as lists are endless now. The sort, filters and view are remembered in this
 * browser and come back when the address has none (#1623); `FilterBar` shows
 * the Reset button. A page whose tabs switch in place (usePageTab) passes
 * `IN_PLACE`: its filters then change the address without a page load, which
 * would start the whole page over on the tab's own route. A second choice
 * before the page of the first is here changes the address the first one asked
 * for, so a search and then a filter are both kept.
 */
export function useUrlFilters<K extends string>(
	defaults: Record<K, string>,
	{ inPlace = false }: { inPlace?: boolean } = {}
): [
	Record<K, string>,
	(patch: Partial<Record<K, string>>) => void,
	FilterMemory,
] {
	const { go } = useWantedUrl();
	const pathname = usePathname();
	const params = useSearchParams();

	const filters = useMemo(() => {
		const out: Record<string, string> = { ...defaults };
		for (const key of Object.keys(defaults)) {
			const value = params.get(key);
			if (value !== null) {
				out[key] = value;
			}
		}
		return out as Record<K, string>;
	}, [defaults, params]);

	const list = useMemo(() => {
		const { choices, linkedBy, name } = memoryOf(pathname, defaults);
		return addressList(name, choices, linkedBy);
	}, [pathname, defaults]);
	const { changed, reset, restored, state } = useAddressMemory(
		list,
		replaceAddress
	);
	const ready = state === "ready";
	const latestReset = useRef(reset);
	useEffect(() => {
		latestReset.current = reset;
	});
	useEffect(
		() => (changed ? offerReset(() => latestReset.current()) : undefined),
		[changed]
	);

	const setFilters = useCallback(
		(patch: Partial<Record<K, string>>) => {
			const hrefOf = (wanted: URL) => filterHref(wanted, patch, defaults);
			if (inPlace) {
				replaceAddress(hrefOf(wantedUrl()));
			} else {
				go(hrefOf);
			}
		},
		[defaults, go, inPlace]
	);

	const memory = useMemo(
		() => ({ changed, ready, reset: () => latestReset.current(), restored }),
		[changed, ready, restored]
	);
	return [filters, setFilters, memory];
}

/**
 * A saved filter that fits nothing any more must not hide what waits (#2002):
 * pass whether the list came back empty, and it shows everything instead. A
 * filter picked on this visit, or one in a link, stays.
 */
export function useNothingHidden(
	{ reset, restored }: FilterMemory,
	isEmpty: boolean
) {
	useEffect(() => {
		if (restored && isEmpty) {
			reset();
		}
	}, [isEmpty, reset, restored]);
}
