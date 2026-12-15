"use client";

import {
	type ArrangedSection,
	arrangeSection,
	sectionOf,
} from "@hype/contracts/nav-layout-merge";
import { usePathname } from "next/navigation";

import { isInSection, isNavVisible, primaryNav } from "@/config/nav";
import type { NavItem } from "@/config/nav-types";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { useNav } from "@/hooks/use-nav-layout";
import { NAV_SECTION, navId } from "@/lib/nav-layout";

/** Every first-level row in its default order, also ones this viewer lacks. */
export const PRIMARY_NAV_IDS: readonly string[] = primaryNav.map((item) =>
	navId(item.href)
);

const BY_ID = new Map(primaryNav.map((item) => [navId(item.href), item]));

export interface PrimaryNav extends ArrangedSection {
	item: (id: string) => NavItem | undefined;
	/** The row of the open page: it always shows. */
	locked: ReadonlySet<string>;
}

/** The first-level rows this viewer may open, in the order they chose. */
export function usePrimaryNav(): PrimaryNav {
	const saved = useNav();
	const pathname = usePathname();
	const { data: me } = useMe();
	const flags = useFlags();
	const viewer = me?.user ?? null;
	const mine = primaryNav.filter((item) => isNavVisible(item, viewer, flags));
	const locked = new Set(
		mine
			.filter((item) => isInSection(item, pathname, viewer, flags))
			.map((item) => navId(item.href))
	);
	return {
		...arrangeSection(
			mine.map((item) => navId(item.href)),
			sectionOf(saved?.layout, NAV_SECTION),
			locked
		),
		item: (id) => BY_ID.get(id),
		locked,
	};
}
