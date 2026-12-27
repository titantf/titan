import "@/components/site/corner.css";

import type { SiteAlerts } from "@hype/contracts/admin";
import { INGAME_HEADER } from "@hype/contracts/ingame";
import { cn } from "@hype/ui/lib/utils";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { SiteAlertFloat } from "@/components/admin/site-alert";
import { CornerMiniChat } from "@/components/chat/corner-mini-chat";
import { PresenceHeartbeat } from "@/components/core/presence-heartbeat";
import { AvatarRedraw } from "@/components/flair/avatar-redraw";
import { LiveTradeFloat } from "@/components/market/live-trade/live-trade-lazy";
import { NotifyLayer } from "@/components/notify/notify-layer";
import { SeasonalMusic } from "@/components/seasonal/music/music-lazy";
import { SeasonalLayer } from "@/components/seasonal/seasonal-layer";
import { StaffTwoStepNotice } from "@/components/security/two-step/staff-notice";
import { AppSidebar } from "@/components/site/app-sidebar";
import { BottomTabs } from "@/components/site/bottom-tabs";
import { LookSync } from "@/components/site/look-sync";
import { NavLayoutProvider } from "@/components/site/nav-layout-provider";
import { SeenBadges } from "@/components/site/new-badge";
import { RailSidebarProvider } from "@/components/site/rail-sidebar-provider";
import { PageBehind } from "@/components/site/route-dialog/behind";
import { RouteDialogHost } from "@/components/site/route-dialog/host";
import {
	RailBalance,
	SHELL_MEASURES,
	ShellColumn,
} from "@/components/site/shell-column";
import { SkipLink } from "@/components/site/skip-link";
import { SkulletShell } from "@/components/site/skullet-shell";
import { OwnSite } from "@/components/site-themes/own-site";
import { SiteThemeTry } from "@/components/site-themes/site-theme-try";
import { NewPostButton } from "@/components/social/new-post-button";
import { StormFloat } from "@/components/storms/storms-lazy";
import { PageBackgroundLayer } from "@/components/tf2/backdrop/page-background-lazy";
import { getT } from "@/i18n/server";
import { apiGetPublicOrNull } from "@/lib/api";
import { inLauncher } from "@/lib/launcher-shell";
import { NAV_COOKIE, parseNav, RAIL_OPEN_COOKIE } from "@/lib/nav-layout";
import { RAIL_WIDTH_COOKIE, railWidth } from "@/lib/rail-width";

/** Public site alerts for the first HTML (no post-hydration layout shift). */
async function loadAlerts(): Promise<SiteAlerts | null> {
	try {
		return await apiGetPublicOrNull<SiteAlerts>("/api/admin/alerts");
	} catch {
		return null; // the client query retries
	}
}

/**
 * App shell, without a frame or rules: the content column sits in the middle
 * of the window and the navigation rail (nav from src/config/nav.ts) is an
 * icon column fixed to the left edge, which opens on hover. The rail has no
 * fill, so the page gives way to it: from `md` the row holds the rail's place
 * (`rail-room`, in AppSidebar), the shell, and an empty box on the right
 * (`rail-balance`) that keeps the column in the middle of a wide window
 * (src/rail.css). The column is `--page-max` wide at most; it is shared with
 * the staff console (components/site/shell-column.tsx).
 * A page that wants the full width marks an element with `data-shell-wide`.
 * "Full width" in Settings (`data-full-width` on <html>, src/site-looks.css)
 * does the same for every page.
 * Phones have no header: one floating bar at the bottom (bottom-tabs.tsx),
 * whose last button opens the nav and the account as a drawer.
 * Announcements are never a strip on top of the page: a page with a right
 * column shows them there (SiteAlertRail), and everywhere else they are a
 * pill in the bottom right corner that opens a card (SiteAlertFloat). A
 * running Overcharge Storm is a pill at the bottom too (StormFloat).
 * `--rail-pad` is the rail's gap to the screen edge; `--shell-chrome` is the
 * height the phone bar and the screen's safe areas take, for full-height pages.
 * `--page-top` is the space above every page's first heading or panel (24px
 * on a phone, 40px from `md`). It lives here, on <main>, once: pages add no
 * top space of their own. Only a full-screen scene that fills the window
 * edge to edge opts out, with PAGE_FLUSH (components/site/page-header.tsx),
 * and keeps its own words clear of the top. A full-height page
 * subtracts `--page-top` as well as `--shell-chrome`.
 * `--page-side` is the room <main> keeps on both sides of every page on a
 * phone and a tablet, on top of the page's own 16px or 24px: 24px from the
 * screen edge on a phone, 40px from `md` (#1384). None from `xl`, where the
 * column is centred, and none for a PAGE_FLUSH scene, in Titan Desktop or in
 * the game's panel. A row that must reach the screen edge takes it back with
 * `page-bleed` (index.css).
 * No page ends with a footer (#759): its links are in the rail and the
 * account menu's submenus ("Explore" when signed out), and the menu's foot
 * shows the build and the owner line (menu-fine-print.tsx, #1054).
 * Inside Titan Desktop (lib/launcher-shell.ts) the page comes without rail
 * and phone bar: the launcher around it has the navigation.
 * Whether the rail is kept open is one saved setting with the staff console
 * (RailSidebarProvider): the account menu's switch and Ctrl/Cmd+B flip it.
 * So is the width the rail's edge was dragged to (#1820).
 */
export default async function SiteLayout({
	children,
	modal,
}: {
	children: ReactNode;
	/** The @modal slot: a page opened over this one (@modal/default.tsx). */
	modal: ReactNode;
}) {
	const [alerts, cookieStore, headerStore, t] = await Promise.all([
		loadAlerts(),
		cookies(),
		headers(),
		getT(),
	]);
	const savedNav = parseNav(cookieStore.get(NAV_COOKIE)?.value);
	const launcher = inLauncher(cookieStore);
	const railKeptOpen = cookieStore.get(RAIL_OPEN_COOKIE)?.value === "1";
	// The game's MOTD panel (src/proxy.ts, @hype/contracts/ingame) never plays
	// the seasonal music: players hear the game, not a carol, when they join
	// (#1102). Without SeasonalMusic the music toggles hide there too.
	const ingame = headerStore.get(INGAME_HEADER) === "1";
	return (
		<SkulletShell>
			<NavLayoutProvider saved={savedNav}>
				<RailSidebarProvider
					className={cn(
						SHELL_MEASURES,
						"[--page-top:1.5rem] md:[--shell-chrome:0rem]",
						launcher
							? "[--composer-bottom:1rem] [--shell-chrome:0rem]"
							: "[--shell-chrome:calc(5rem+env(safe-area-inset-top)+env(safe-area-inset-bottom))] md:[--page-top:2.5rem]",
						launcher || ingame
							? "[--page-side:0rem]"
							: "[--page-side:calc(var(--spacing)*2)] md:[--page-side:1rem] xl:[--page-side:0rem]"
					)}
					keptOpen={railKeptOpen}
					savedWidth={railWidth.parse(
						cookieStore.get(RAIL_WIDTH_COOKIE)?.value
					)}
				>
					<SkipLink label={t("Skip to content")} />
					{/* The viewer's own design on the whole website (#1947). */}
					<OwnSite />
					<PageBackgroundLayer />
					{launcher ? null : <AppSidebar keptOpen={railKeptOpen} />}
					<div
						className={cn(
							"group/shell relative flex min-w-0 flex-1 flex-col",
							!launcher &&
								"pt-[env(safe-area-inset-top)] pb-[calc(5rem+env(safe-area-inset-bottom))] md:pt-0 md:pb-0"
						)}
						data-launcher={launcher ? "" : undefined}
						data-shell=""
					>
						<ShellColumn
							notices={
								<>
									<SiteAlertFloat initial={alerts} />
									{launcher || ingame ? null : <StaffTwoStepNotice />}
								</>
							}
						>
							<PageBehind>{children}</PageBehind>
						</ShellColumn>
						<RouteDialogHost>{modal}</RouteDialogHost>
						<PresenceHeartbeat />
						<NotifyLayer />
						<LookSync />
						{/* The countdown while a site theme is tried on (#1784). */}
						<SiteThemeTry />
						<SeenBadges />
						{/* Their 3D avatar follows the pose they wear (#1969). */}
						{ingame ? null : <AvatarRedraw />}
						<SeasonalLayer />
						{/* The launcher keeps its own sound settings; the game panel has none. */}
						{launcher || ingame ? null : <SeasonalMusic />}
						{/* An Overcharge Storm is on (#1973); the launcher has its own. */}
						{launcher || ingame ? null : <StormFloat />}
						{/* An invite to a live trade, or the way back to the table (#535). */}
						{ingame ? null : <LiveTradeFloat />}
						{/* The popped-out mini chat follows the player to every page. */}
						{launcher || ingame ? null : <CornerMiniChat />}
						{/* Write a post from any page (#1552). */}
						{ingame ? null : <NewPostButton />}
					</div>
					{launcher ? null : (
						<>
							<RailBalance />
							<BottomTabs />
						</>
					)}
				</RailSidebarProvider>
			</NavLayoutProvider>
		</SkulletShell>
	);
}
