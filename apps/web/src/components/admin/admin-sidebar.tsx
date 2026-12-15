"use client";

import type { StaffQueues } from "@hype/contracts/staff-queues";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarRail,
	useSidebar,
} from "@hype/ui/components/sidebar";
import { useQuery } from "@tanstack/react-query";
import {
	ArrowLeftIcon,
	PanelLeftCloseIcon,
	PanelLeftOpenIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import { ADMIN_ROW, AdminNavGroup } from "@/components/admin/admin-nav-group";
import { saveFolded } from "@/components/admin/admin-nav-state";
import { LogoMark } from "@/components/site/logo";
import { activeAdminHref, visibleAdminNavGroups } from "@/config/admin-nav";
import { useFlags } from "@/hooks/use-flags";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

const ROLE_LABEL: Record<string, string> = {
	admin: "Admin",
	mod: "Moderator",
	root: "Owner",
};

/** Query key of the staff queue counts; managers invalidate it after they clear an item. */
export const STAFF_QUEUES_KEY = ["admin", "queues"] as const;

/** How much is waiting in each staff queue (sidebar and console home). */
export function useStaffQueues() {
	return useQuery({
		queryFn: () => api.get<StaffQueues>("/api/admin/queues"),
		queryKey: STAFF_QUEUES_KEY,
		refetchInterval: livePoll(60_000),
		staleTime: 30_000,
	});
}

/** The foot rows: same size as the nav rows, quieter words. */
const FOOT = `${ADMIN_ROW} text-foreground/55`;

const noStore = () => () => undefined;
const MAC = /Mac|iPhone|iPad/;
/** Mac keyboards show the shortcut as Cmd; the server renders Ctrl. */
function useMacKeys() {
	return useSyncExternalStore(
		noStore,
		() => MAC.test(navigator.platform),
		() => false
	);
}

/**
 * Minimal like Kinde's dashboard and Update Night's admin: plain words with
 * their icons on the page's own background, group names that fold, a soft
 * fill on the current page, no edge line. Collapses to an icon rail with a
 * tooltip per row (the foot button or Ctrl/Cmd+B). Below `md` the bottom
 * tab bar stands in for it.
 */
export function AdminSidebar({
	folded: savedFolded,
	role,
}: {
	folded: string[];
	role: string;
}) {
	const pathname = usePathname();
	const { isMobile, state, toggleSidebar } = useSidebar();
	const flags = useFlags();
	const groups = visibleAdminNavGroups(role, flags);
	const activeHref = activeAdminHref(pathname);
	const activeGroup = groups.find((g) =>
		g.items.some((i) => i.href === activeHref)
	)?.title;
	// The group of the page you are on opens when you arrive, even if folded;
	// folding it again holds until you go to another page.
	const [folded, setFolded] = useState(() =>
		savedFolded.filter((t) => t !== activeGroup)
	);
	const [seenGroup, setSeenGroup] = useState(activeGroup);
	if (seenGroup !== activeGroup) {
		setSeenGroup(activeGroup);
		setFolded((now) => now.filter((t) => t !== activeGroup));
	}
	const fold = (title: string) => {
		const next = folded.includes(title)
			? folded.filter((t) => t !== title)
			: [...folded, title];
		setFolded(next);
		saveFolded(next);
	};
	const { data: queues } = useStaffQueues();
	const mac = useMacKeys();
	const keys = mac ? "Cmd B" : "Ctrl B";
	const collapsed = state === "collapsed";

	// Below `md` the bottom tab bar (admin-bottom-tabs.tsx) is the console's
	// navigation: no drawer copy of the sidebar there.
	if (isMobile) {
		return null;
	}

	return (
		<Sidebar
			className="border-r-0 **:data-[sidebar=sidebar]:bg-background"
			collapsible="icon"
			variant="sidebar"
		>
			<SidebarHeader className="h-16 justify-center px-2">
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton
							className="h-12 rounded-xl px-2 hover:bg-foreground/[0.05] group-data-[collapsible=icon]:size-10! group-data-[collapsible=icon]:justify-center"
							render={<Link href="/admin" />}
							size="lg"
							tooltip="Staff console"
						>
							<LogoMark className="size-8 shrink-0" small />
							<span className="grid leading-tight">
								<span className="font-semibold text-[16px]">Staff console</span>
								<span className="text-[13px] text-foreground/50">
									{ROLE_LABEL[role] ?? role}
								</span>
							</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
			</SidebarHeader>
			<SidebarContent className="gap-0 px-1 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]">
				{/* Landmark for the menu groups; `contents` keeps the flex layout. */}
				<nav aria-label="Staff console" className="contents">
					{groups.map((group) => (
						<AdminNavGroup
							activeHref={activeHref}
							folded={folded.includes(group.title)}
							group={group}
							key={group.title}
							onFold={fold}
							queues={queues}
						/>
					))}
				</nav>
			</SidebarContent>
			<SidebarFooter className="gap-0.5 px-2 pb-3">
				<SidebarMenu className="gap-0.5">
					<SidebarMenuItem>
						<SidebarMenuButton
							className={FOOT}
							render={<Link href="/" />}
							tooltip="Back to titan.tf"
						>
							<ArrowLeftIcon aria-hidden="true" />
							<span>Back to titan.tf</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
					{isMobile ? null : (
						<SidebarMenuItem>
							<SidebarMenuButton
								aria-expanded={!collapsed}
								aria-keyshortcuts={mac ? "Meta+B" : "Control+B"}
								className={FOOT}
								onClick={toggleSidebar}
								tooltip={`Expand sidebar (${keys})`}
							>
								{collapsed ? (
									<PanelLeftOpenIcon aria-hidden="true" />
								) : (
									<PanelLeftCloseIcon aria-hidden="true" />
								)}
								<span className="flex flex-1 items-center justify-between gap-2">
									{collapsed ? "Expand sidebar" : "Collapse sidebar"}
									<span className="text-[13px] text-foreground/40">{keys}</span>
								</span>
							</SidebarMenuButton>
						</SidebarMenuItem>
					)}
				</SidebarMenu>
			</SidebarFooter>
			<SidebarRail />
		</Sidebar>
	);
}
