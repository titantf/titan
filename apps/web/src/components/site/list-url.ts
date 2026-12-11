"use client";

import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

/** Params that point at a place in the old list: a new search or order starts over. */
const POSITION_PARAMS = ["page", "cursor"];

/**
 * The list's state in the URL (search, sort, filters), so a view can be shared
 * and Back works. `update` changes some params, keeps the others, drops the
 * page or cursor and replaces the history entry without scrolling.
 */
export function useListUrl() {
	const router = useRouter();
	const pathname = usePathname();
	const params = useSearchParams();
	const [pending, startTransition] = useTransition();

	const update = (changes: Readonly<Record<string, string | null>>) => {
		const query = new URLSearchParams(params.toString());
		for (const [key, value] of Object.entries(changes)) {
			if (value) {
				query.set(key, value);
			} else {
				query.delete(key);
			}
		}
		for (const key of POSITION_PARAMS) {
			query.delete(key);
		}
		const qs = query.toString();
		startTransition(() => {
			router.replace(`${pathname}${qs ? `?${qs}` : ""}` as Route, {
				scroll: false,
			});
		});
	};

	return { params, pathname, pending, update };
}
