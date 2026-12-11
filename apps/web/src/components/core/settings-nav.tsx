"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

export const SETTINGS_TABS = [
	{ href: "/settings/general", title: "General" },
	{ href: "/settings/privacy", title: "Privacy & Trading" },
	{ href: "/settings/customization", title: "Look & Feel" },
	{ href: "/settings/game", title: "Game" },
	{ href: "/settings/plus", title: "Titan+" },
	{ href: "/settings/sessions", title: "Sessions" },
	{ href: "/settings/connections", title: "Connections" },
	{ href: "/settings/data", title: "Your data" },
] as const;

export function SettingsNav({
	tabs = SETTINGS_TABS,
	activeHref,
}: {
	/** Another tab list (a design preview of a section that is not live yet). */
	tabs?: readonly { href: string; title: string }[];
	/** The tab to mark as current when the page is not under /settings. */
	activeHref?: string;
} = {}) {
	const pathname = usePathname();
	return (
		<nav
			aria-label="Settings"
			className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:mx-0 md:flex-col md:overflow-visible"
		>
			{tabs.map((tab) => {
				const active = (activeHref ?? pathname) === tab.href;
				return (
					<Link
						aria-current={active ? "page" : undefined}
						className={cn(
							"hover:bg-muted shrink-0 rounded-md px-2.5 py-1.5 text-sm transition-colors",
							active
								? "bg-muted text-foreground font-medium"
								: "text-muted-foreground"
						)}
						href={tab.href as Route}
						key={tab.href}
					>
						{tab.title}
					</Link>
				);
			})}
		</nav>
	);
}
