"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { NewBadge } from "@/components/site/new-badge";
import { SubNav } from "@/components/site/sub-nav";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";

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
		description:
			"Who can see your profile, send you trades, and the players you blocked.",
		href: "/settings/privacy",
		title: "Privacy",
	},
	{
		description:
			"Theme, menu, motion and sounds. What you wear is in your Loadout.",
		href: "/settings/customization",
		title: "Customization",
	},
	{ href: "/settings/game", title: "Game" },
	{ href: "/settings/sessions", title: "Sessions" },
	{ href: "/settings/connections", title: "Connections" },
	{ href: "/settings/data", title: "Your data" },
];

const SECURITY_TAB: SettingsTab = {
	description:
		"Two-step sign-in: your authenticator app, passkeys and recovery codes.",
	href: "/settings/security",
	title: "Security",
};

const STAFF_TABS: readonly SettingsTab[] = SETTINGS_TABS.flatMap((tab) =>
	tab.href === "/settings/sessions" ? [SECURITY_TAB, tab] : [tab]
);

/** Two-step sign-in is for staff accounts (#484), so only they get the tab. */
const useSettingsTabs = () =>
	useMe().data?.twoStep ? STAFF_TABS : SETTINGS_TABS;

/**
 * Settings on desktop: a side rail in SubNav's type and colours, the
 * current tab marked by an accent bar on its left. Phones, and a page made
 * narrow by the open side menu, get `SettingsSubNav` above the title instead
 * (the settings layout decides).
 */
export function SettingsNav() {
	const t = useT();
	const tabs = useSettingsTabs();
	const pathname = usePathname();
	return (
		<nav aria-label={t("Settings")} className="flex flex-col gap-0.5">
			{tabs.map((tab) => {
				const active = pathname === tab.href;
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
						{t(tab.title)}
						<NewBadge className="ml-2 align-middle" href={tab.href} />
					</Link>
				);
			})}
		</nav>
	);
}

/** Settings without room for the side rail: the site's SubNav. */
export function SettingsSubNav() {
	const t = useT();
	const tabs = useSettingsTabs();
	return (
		<SubNav
			className="md:@min-[40rem]/settings:hidden"
			items={tabs.map((tab) => ({
				exact: true,
				href: tab.href,
				title: t(tab.title),
			}))}
			label={t("Settings")}
		/>
	);
}

/** The current tab's one line under the Settings title. */
export function SettingsDescription() {
	const t = useT();
	const pathname = usePathname();
	return t(
		STAFF_TABS.find((tab) => tab.href === pathname)?.description ??
			SETTINGS_SUMMARY
	);
}
