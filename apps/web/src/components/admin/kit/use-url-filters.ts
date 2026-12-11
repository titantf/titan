"use client";

import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

/**
 * Filters kept in the address bar, so a filtered staff list can be shared,
 * reloaded and reached with the back button. Values equal to the default are
 * left out of the address. Changing any filter except `page` returns to page 1.
 */
export function useUrlFilters<K extends string>(
	defaults: Record<K, string>
): [Record<K, string>, (patch: Partial<Record<K, string>>) => void] {
	const router = useRouter();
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

	const setFilters = useCallback(
		(patch: Partial<Record<K, string>>) => {
			const next = new URLSearchParams(params.toString());
			if (!("page" in patch)) {
				next.delete("page");
			}
			for (const [key, value] of Object.entries(patch)) {
				if (
					value === undefined ||
					value === "" ||
					value === (defaults as Record<string, string>)[key]
				) {
					next.delete(key);
				} else {
					next.set(key, String(value));
				}
			}
			const qs = next.toString();
			router.replace(`${pathname}${qs ? `?${qs}` : ""}` as Route, {
				scroll: false,
			});
		},
		[defaults, params, pathname, router]
	);

	return [filters, setFilters];
}

/** Page number from a filter string, never below 1. */
export const pageOf = (value: string | undefined): number =>
	Math.max(1, Math.floor(Number(value)) || 1);
