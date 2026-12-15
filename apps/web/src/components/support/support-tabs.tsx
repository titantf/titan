"use client";

import { SubNav, type SubNavItem } from "@/components/site/sub-nav";

/** The support area's pages, named as the menus name them. */
const ITEMS: SubNavItem[] = [
	{ exact: true, href: "/support", title: "Overview" },
	{ href: "/help", title: "Help" },
	{ href: "/tickets", title: "Tickets" },
	{ href: "/support/report", title: "Report" },
	{ href: "/apply", title: "Apply" },
	{ href: "/sponsorship", title: "Sponsorship" },
	{ href: "/startups", title: "Startups" },
];

/** Secondary navigation shared by the support area. */
export function SupportTabs() {
	return <SubNav items={ITEMS} label="Support" />;
}
