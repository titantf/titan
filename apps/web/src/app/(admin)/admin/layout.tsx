import { cn } from "@hype/ui/lib/utils";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { AdminBottomTabs } from "@/components/admin/admin-bottom-tabs";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { requireAdminRole } from "@/components/admin/require-role";
import { HashReveal } from "@/components/admin/search/hash-reveal";
import { StaffTwoStepNotice } from "@/components/security/two-step/staff-notice";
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
import { TopBar } from "@/components/site/top-bar";
import { RAIL_OPEN_COOKIE } from "@/lib/nav-layout";
import { RAIL_WIDTH_COOKIE, railWidth } from "@/lib/rail-width";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: { default: "Admin", template: "%s · Admin · titan.tf" },
};

/**
 * Admin console shell: staff only (mod+); pages narrow further. From `md`
 * the navigation is the site's rail (AdminSidebar, src/rail.css): its place
 * in the row (`rail-room`) widens with it, so the page gives way to it as on
 * the site. The page column is the site's own (ShellColumn), so every page has
 * the site's width and "Full width" and "Menu beside the page" place it here
 * too (#1665). Each page uses PageContainer or StaffPage and sets no width of
 * its own (admin-containers.test.ts).
 * Whether the rail is kept open is the site's own setting
 * (RailSidebarProvider, the "Keep sidebar open" cookie): the account menu's
 * switch or Ctrl/Cmd+B on either side keeps both rails open or closes both
 * to their icons (#1333). The page top
 * is the site's: `--page-top` (24px under the phone bar, 40px from `md`) on
 * <main>, once, so console pages add no top space of their own. Below `md`
 * the bottom tab bar (AdminBottomTabs) stands in for the rail; the
 * site's bar is not mounted here, so it is the only bar on the page, and
 * <main> keeps its height free at the bottom as the site shell does. Its
 * last slot opens the site's phone drawer with every staff page
 * (AdminSidebar).
 * One record of a list opens over it in the site's route dialog, from a slot
 * of its own (@modal, #2015).
 */
export default async function AdminLayout({
	children,
	modal,
}: {
	children: ReactNode;
	/** The @modal slot: a page opened over this one. */
	modal: ReactNode;
}) {
	const me = await requireAdminRole("mod");
	const cookieStore = await cookies();
	const keptOpen = cookieStore.get(RAIL_OPEN_COOKIE)?.value === "1";
	return (
		<SkulletShell>
			<RailSidebarProvider
				className={cn(
					SHELL_MEASURES,
					"[--page-side:0rem] [--page-top:1.5rem] md:[--page-top:2.5rem]"
				)}
				keptOpen={keptOpen}
				savedWidth={railWidth.parse(cookieStore.get(RAIL_WIDTH_COOKIE)?.value)}
			>
				<SkipLink />
				<HashReveal />
				<AdminSidebar role={me.user.role} />
				<RailBalance />
				<div
					className="relative flex min-w-0 flex-1 flex-col pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0"
					data-shell=""
				>
					<TopBar />
					<ShellColumn notices={<StaffTwoStepNotice />}>
						<PageBehind>{children}</PageBehind>
					</ShellColumn>
					<RouteDialogHost>{modal}</RouteDialogHost>
				</div>
				<AdminBottomTabs role={me.user.role} />
			</RailSidebarProvider>
		</SkulletShell>
	);
}
