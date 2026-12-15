import { linkTargetProps } from "@hype/contracts/own-site";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { SnowFooterToggle } from "@/components/seasonal/snow-footer-toggle";
import type { NavLink } from "@/config/nav-types";
import { siteFooterColumns } from "@/config/site-links";

import { BuildStamp } from "./build-stamp";
import { PlusSupportLine } from "./plus-support-line";

const LINK =
	"rounded-sm outline-none transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring";

function FooterLink({ link }: { link: NavLink }) {
	if (link.external) {
		return (
			<a className={LINK} href={link.href} {...linkTargetProps(link.href)}>
				{link.title}
			</a>
		);
	}
	return (
		<Link className={LINK} href={link.href as Route} prefetch={false}>
			{link.title}
		</Link>
	);
}

/**
 * The quiet end of every page: help, news and the rules, which have no row in
 * the sidebar (`SITE_FOOTER_COLUMNS`, config/site-links.ts).
 * `drawer`: the same links, smaller, at the bottom of the phone drawer.
 * Both end with the build the site runs (build-stamp.tsx).
 * Mounted by the site layout under the public reading pages (public-footer.tsx)
 * and by the landing. A page that fills the screen (chat) marks itself
 * `data-shell-full` and the footer stays away.
 */
export function SiteFooter({
	variant = "page",
}: {
	variant?: "page" | "drawer";
}) {
	const year = new Date().getFullYear();
	if (variant === "drawer") {
		return (
			<nav
				aria-label="Help and legal"
				className="flex flex-wrap gap-x-3 gap-y-1.5 px-4 pt-5 pb-2 text-muted-foreground text-xs"
			>
				{siteFooterColumns.flatMap((column) =>
					column.links.map((link) => <FooterLink key={link.href} link={link} />)
				)}
				<PlusSupportLine className="basis-full pt-1" />
				<BuildStamp className="basis-full pt-1" />
			</nav>
		);
	}
	return (
		<footer
			className={cn(
				"mt-12 px-4 pt-6 pb-8 text-muted-foreground text-sm",
				"group-has-[[data-shell-full]]/shell:hidden",
				// Keep the last line clear of the announcement pill above the phone nav.
				"max-md:group-has-[[data-announcement-float]]/shell:pb-20"
			)}
			data-site-footer=""
		>
			<nav
				aria-label="Help and legal"
				className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3"
			>
				{siteFooterColumns.map((column) => (
					<div key={column.title}>
						<h2 className="mb-2 font-semibold text-foreground text-xs">
							{column.title}
						</h2>
						<ul className="space-y-1.5">
							{column.links.map((link) => (
								<li key={link.href}>
									<FooterLink link={link} />
								</li>
							))}
						</ul>
					</div>
				))}
			</nav>
			<PlusSupportLine className="mt-6 text-xs" />
			<p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
				<span className="font-semibold text-foreground text-sm">
					© {year} Titan
				</span>
				<span>Not affiliated with Valve Corporation or Steam.</span>
				<BuildStamp />
				<SnowFooterToggle className="sm:ml-auto" />
			</p>
		</footer>
	);
}
