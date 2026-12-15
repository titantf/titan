"use client";

import { SubNav } from "@/components/site/sub-nav";

/** Sub-navigation for an arcade game (play / history / fair): the site's SubNav. */
export function CasinoSubNav({
	links,
}: {
	links: { href: string; label: string }[];
}) {
	return (
		<SubNav
			items={links.map((link) => ({
				exact: true,
				href: link.href,
				title: link.label,
			}))}
			label="Game"
		/>
	);
}
