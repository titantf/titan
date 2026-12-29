"use client";

import { usePathname } from "next/navigation";

import { RowCount } from "@/components/site/nav-row";
import { isNavVisible } from "@/config/nav-rules";
import {
	isSectionPage,
	type NavSection,
	sectionAt,
} from "@/config/section-tabs";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { useNavMarks } from "@/hooks/use-nav-marks";
import { viewerOf } from "@/lib/staff-role";

import { useCloseDialog } from "./route-dialog/context";
import { SubNav } from "./sub-nav";
import { SubNavMore } from "./sub-nav-more";

/** With more tabs than this, a tablet is too narrow for them (#5276). */
const FIT_A_TABLET = 7;

function Tabs({
	pathname,
	prefetch,
	section,
}: {
	pathname: string;
	prefetch?: false;
	section: NavSection;
}) {
	const viewer = viewerOf(useMe().data);
	const flags = useFlags();
	// The tab that leads to what the section's row is marked for (#1869).
	const marks = useNavMarks();
	const items = section.pages
		.filter(
			(page) =>
				isNavVisible(page, viewer, flags) || isSectionPage(page, pathname)
		)
		.map((page) => ({
			active: isSectionPage(page, pathname),
			href: page.href,
			title: (
				<>
					{page.tabTitle ?? page.title}
					<RowCount {...marks([{ href: page.href }])} />
				</>
			),
		}));
	return items.length > 1 ? (
		<SubNav
			items={items}
			label={`${section.title} pages`}
			more={items.length > FIT_A_TABLET ? SubNavMore : undefined}
			prefetch={prefetch}
		/>
	) : null;
}

/**
 * The tabs of the Outpost, the Inventory, the Petdex, the Bank and the Shop:
 * the same pages in the same order as in the sidebar (config/section-tabs.ts,
 * #1635). `PageHeader` puts them over its title, so a page that moves to
 * another section in the sidebar moves here too.
 * A page in the route dialog has none: the page behind it does.
 * `path` is for a picture of a page (#1891): the page it shows, not the open one.
 */
export function SectionTabs({ path }: { path?: string }) {
	const open = usePathname();
	const inDialog = useCloseDialog() !== null;
	const pathname = path ?? open;
	const section = inDialog ? null : sectionAt(pathname);
	return section ? (
		<Tabs
			pathname={pathname}
			prefetch={path ? false : undefined}
			section={section}
		/>
	) : null;
}
