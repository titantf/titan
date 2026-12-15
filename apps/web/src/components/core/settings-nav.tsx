"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { SubNav } from "@/components/site/sub-nav";

export interface SettingsTab {
	/** The page's one line under the Settings title (else the summary). */
	description?: string;
	href: string;
	title: string;
}

export const SETTINGS_SUMMARY =
	"Manage your profile, privacy, appearance, in-game preferences and devices.";

export const SETTINGS_TABS: readonly SettingsTab[] = [
	{ href: "/settings/general", title: "General" },
	{
		description: "Who can see your profile and send you trades.",
		href: "/settings/privacy",
		title: "Privacy",
	},
	{
		description: "Theme, colours, snow and motion.",
		href: "/settings/customization",
		title: "Customization",
	},
	{ href: "/settings/game", title: "Game" },
	{ href: "/settings/plus", title: "Titan+" },
	{ href: "/settings/sessions", title: "Sessions" },
	{ href: "/settings/connections", title: "Connections" },
	{ href: "/settings/data", title: "Your data" },
];

interface SettingsNavProps {
	/** The tab to mark as current when the page is not under /settings. */
	activeHref?: string;
	/** Another tab list (a design preview of a section that is not live yet). */
	tabs?: readonly SettingsTab[];
}

/**
 * Settings on desktop: a side rail in SubNav's type and colours, the
 * current tab marked by an accent bar on its left. Phones get
 * `SettingsSubNav` above the title instead.
 */
export function SettingsNav({
	tabs = SETTINGS_TABS,
	activeHref,
}: SettingsNavProps = {}) {
	const pathname = usePathname();
	return (
		<nav aria-label="Settings" className="hidden flex-col gap-0.5 md:flex">
			{tabs.map((tab) => {
				const active = (activeHref ?? pathname) === tab.href;
				return (
					<Link
						aria-current={active ? "page" : undefined}
						className={cn(
							"relative py-1.5 pl-3 text-muted-foreground text-sm transition-colors before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full hover:text-foreground",
							active && "font-medium text-foreground before:bg-brand"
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

/** Settings on phones: the site's SubNav, above the title. */
export function SettingsSubNav({
	tabs = SETTINGS_TABS,
	activeHref,
}: SettingsNavProps = {}) {
	return (
		<SubNav
			className="md:hidden"
			items={tabs.map((tab) => ({
				active: activeHref ? tab.href === activeHref : undefined,
				exact: true,
				href: tab.href,
				title: tab.title,
			}))}
			label="Settings"
		/>
	);
}

/** The current tab's one line under the Settings title. */
export function SettingsDescription() {
	const pathname = usePathname();
	return (
		SETTINGS_TABS.find((tab) => tab.href === pathname)?.description ??
		SETTINGS_SUMMARY
	);
}
