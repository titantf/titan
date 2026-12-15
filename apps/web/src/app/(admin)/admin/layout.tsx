import { SidebarInset, SidebarProvider } from "@hype/ui/components/sidebar";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { CSSProperties, ReactNode } from "react";

import { AdminBottomTabs } from "@/components/admin/admin-bottom-tabs";
import {
	ADMIN_GROUPS_COOKIE,
	ADMIN_SIDEBAR_COOKIE,
	parseFolded,
} from "@/components/admin/admin-nav-state";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { requireAdminRole } from "@/components/admin/require-role";
import { BuildFooter } from "@/components/site/build-stamp";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/site/skip-link";
import { SkulletShell } from "@/components/site/skullet-shell";
import { TopBar } from "@/components/site/top-bar";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: { default: "Admin", template: "%s · Admin · Titan" },
};

/**
 * Admin console shell: staff only (mod+); pages narrow further. The page top
 * is the site's: `--page-top` (24px under the phone bar, 40px from `md`) on
 * <main>, once, so console pages add no top space of their own. Below `md`
 * the bottom tab bar (AdminBottomTabs) stands in for the sidebar; the
 * site's bar is not mounted here, so it is the only bar on the page, and
 * <main> keeps its height free at the bottom as the site shell does.
 */
export default async function AdminLayout({
	children,
}: {
	children: ReactNode;
}) {
	const me = await requireAdminRole("mod");
	const cookieStore = await cookies();
	const defaultOpen = cookieStore.get(ADMIN_SIDEBAR_COOKIE)?.value !== "false";
	const folded = parseFolded(cookieStore.get(ADMIN_GROUPS_COOKIE)?.value);
	return (
		<SkulletShell>
			<SidebarProvider
				className="[--page-top:1.5rem] md:[--page-top:2.5rem]"
				cookieName={ADMIN_SIDEBAR_COOKIE}
				defaultOpen={defaultOpen}
				// 40px rows: the collapsed rail is 3.5rem, the open one 17rem.
				style={
					{
						"--sidebar-width": "17rem",
						"--sidebar-width-icon": "3.5rem",
					} as CSSProperties
				}
			>
				<SkipLink />
				<AdminSidebar folded={folded} role={me.user.role} />
				<SidebarInset className="min-w-0">
					<TopBar />
					{/* The page top once for every admin page, as in the site layout. */}
					<main
						className="flex-1 pt-(--page-top) pb-[calc(5rem+env(safe-area-inset-bottom))] outline-none md:pb-0"
						id={MAIN_CONTENT_ID}
						tabIndex={-1}
					>
						{children}
						{/* The build the site runs, as at the end of every site page. */}
						<BuildFooter />
					</main>
				</SidebarInset>
				<AdminBottomTabs role={me.user.role} />
			</SidebarProvider>
		</SkulletShell>
	);
}
