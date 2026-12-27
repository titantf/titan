import { linkTargetProps } from "@hype/contracts/own-site";

import { guideAddress } from "@/lib/guide-address";
import { siteHref } from "@/lib/shared";

/*
 * The main site's footer (apps/web/src/components/site/site-footer.tsx, the
 * columns of SITE_FOOTER_COLUMNS in apps/web/src/config/site-links.ts), so a
 * docs page ends the way the site's reading pages do. Links go to the site;
 * "Docs" is this site's home. Keep the columns in step with the site's.
 */
const COLUMNS: { links: { href: string; title: string }[]; title: string }[] = [
	{
		links: [
			{ href: "/docs/help", title: "Help" },
			{ href: siteHref("/support"), title: "Support" },
			{ href: siteHref("/support/report"), title: "Report" },
			{ href: siteHref("/apply"), title: "Apply" },
			{ href: siteHref("/sponsorship"), title: "Creator sponsorship" },
		],
		title: "Help",
	},
	{
		links: [
			{ href: siteHref("/updates"), title: "Updates" },
			{
				href: siteHref("/return-of-the-legends"),
				title: "Return of the Legends",
			},
			{ href: siteHref("/events"), title: "Events" },
			{ href: siteHref("/servers/sponsored"), title: "Sponsored servers" },
			{ href: siteHref("/downloads"), title: "Downloads" },
		],
		title: "Titan",
	},
	{
		links: [
			{ href: siteHref("/rules"), title: "Rules" },
			{ href: siteHref("/terms"), title: "Terms" },
			{ href: siteHref("/privacy"), title: "Privacy" },
			{ href: siteHref("/formatting"), title: "Formatting" },
			{ href: "/docs", title: "Docs" },
		],
		title: "Rules",
	},
];

const LINK =
	"rounded-sm outline-none transition-colors hover:text-fd-foreground hover:underline focus-visible:ring-2 focus-visible:ring-fd-ring";

export function SiteFooter({ className }: { className?: string }) {
	const year = new Date().getFullYear();
	return (
		<footer
			className={`not-prose mt-16 pt-6 pb-8 text-fd-muted-foreground text-sm ${className ?? ""}`}
		>
			<nav
				aria-label="Help and legal"
				className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3"
			>
				{COLUMNS.map((column) => (
					<div key={column.title}>
						<h2 className="mb-2 font-semibold text-fd-foreground text-xs">
							{column.title}
						</h2>
						<ul className="space-y-1.5">
							{column.links.map((link) => (
								<li key={link.href}>
									<a
										className={LINK}
										href={guideAddress(link.href)}
										{...linkTargetProps(link.href)}
									>
										{link.title}
									</a>
								</li>
							))}
						</ul>
					</div>
				))}
			</nav>
			<p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
				<span>© {year} Titan</span>
				<span>Not affiliated with Valve Corporation or Steam.</span>
			</p>
		</footer>
	);
}
