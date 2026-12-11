"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: { href: Route; label: string; match: string[] }[] = [
	{ href: "/support", label: "Overview", match: ["/support"] },
	{ href: "/help", label: "Help Center", match: ["/help"] },
	{ href: "/tickets", label: "Tickets", match: ["/tickets"] },
	{ href: "/support/report", label: "Report", match: ["/support/report"] },
	{ href: "/apply", label: "Apply", match: ["/apply"] },
	{ href: "/sponsorship", label: "Sponsorship", match: ["/sponsorship"] },
	{ href: "/startups", label: "Sponsored Servers", match: ["/startups"] },
];

/** Secondary navigation shared by the support area. */
export function SupportTabs() {
	const pathname = usePathname();
	const [active] = LINKS.filter((l) =>
		l.match.some((m) => pathname === m || pathname.startsWith(`${m}/`))
	).sort((a, b) => b.href.length - a.href.length);
	return (
		<nav className="-mx-1 mb-5 flex gap-1 overflow-x-auto border-b pb-px">
			{LINKS.map((l) => (
				<Link
					className={cn(
						"text-muted-foreground hover:text-foreground relative rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors",
						active?.href === l.href &&
							"text-foreground after:bg-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5"
					)}
					href={l.href}
					key={l.href}
				>
					{l.label}
				</Link>
			))}
		</nav>
	);
}
