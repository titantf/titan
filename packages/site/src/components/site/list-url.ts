"use client";

import { usePathname, useSearchParams } from "next/navigation";

import { changedHref, useWantedUrl } from "./wanted-url";

/**
 * The list's state in the URL (search, sort, filters), so a view can be shared
 * and Back works. `update` changes some params, keeps the others, drops the
 * page or cursor and replaces the history entry without scrolling.
 */
export function useListUrl() {
	const pathname = usePathname();
	const params = useSearchParams();
	const { go, pending } = useWantedUrl();

	const update = (changes: Readonly<Record<string, string | null>>) =>
		go((wanted) => changedHref(wanted, changes));

	return { params, pathname, pending, update };
}
