"use client";

import type { NavChild } from "@/config/nav-types";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { visiblePages } from "@/hooks/use-nav-marks";
import { useNewBadges } from "@/hooks/use-new-badge";
import { type NewIn, newIn } from "@/lib/new-badges/trail";
import { viewerOf } from "@/lib/staff-role";

/** A row of the menus. */
export interface MenuRow {
	children?: NavChild[];
	href: string;
	pages?: NavChild[];
}

/**
 * Whether a row of the menus is new, or leads to something new. Pages this
 * viewer cannot open do not count.
 */
export function useNewIn(): (row: MenuRow, head?: boolean) => NewIn {
	const { data: me } = useMe();
	const flags = useFlags();
	const fresh = useNewBadges();
	return ({ children = [], href, pages = [] }, head) =>
		fresh.size === 0
			? null
			: newIn(
					{
						href,
						pages: visiblePages([...children, ...pages], viewerOf(me), flags),
					},
					fresh,
					head
				);
}
