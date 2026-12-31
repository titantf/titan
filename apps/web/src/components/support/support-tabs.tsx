"use client";

import { HELP_URL } from "@/components/core/docs-link";
import { SubNav, type SubNavItem } from "@/components/site/sub-nav";
import { SubNavMore } from "@/components/site/sub-nav-more";

/** The support area's pages, named as the menus name them. */
const ITEMS: SubNavItem[] = [
	{ exact: true, href: "/support", title: "Overview" },
	{ href: HELP_URL, title: "Help" },
	{ href: "/tickets", title: "My requests" },
	{ href: "/support/topics", title: "Public topics" },
	{ href: "/support/report", title: "Report" },
	{ href: "/apply", title: "Apply" },
	{ href: "/sponsorship", title: "Creator sponsorship" },
	{ href: "/servers/sponsored", title: "Sponsored servers" },
];

/**
 * Secondary navigation shared by the support area. Eight tabs are more than a
 * tablet is wide: what does not fit goes under More, as on a profile.
 */
export function SupportTabs() {
	return <SubNav items={ITEMS} label="Support" more={SubNavMore} />;
}
