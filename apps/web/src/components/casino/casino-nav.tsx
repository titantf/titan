"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Sub-navigation for a casino game (play / history / fair). */
export function CasinoSubNav({
	links,
}: {
	links: { href: string; label: string }[];
}) {
	const pathname = usePathname();
	return (
		<nav className="flex gap-1 border-b">
			{links.map((link) => {
				const active = pathname === link.href;
				return (
					<Link
						className={cn(
							"-mb-px border-b-2 px-3 py-2 text-sm transition-colors",
							active
								? "border-foreground font-medium text-foreground"
								: "border-transparent text-muted-foreground hover:text-foreground"
						)}
						href={link.href as Route}
						key={link.href}
					>
						{link.label}
					</Link>
				);
			})}
		</nav>
	);
}
