"use client";

import type { StaffQueues } from "@hype/contracts/staff-queues";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarRail,
	useSidebar,
} from "@hype/ui/components/sidebar";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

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

/**
 * Minimal like Kinde's dashboard and Update Night's admin: plain words on the
 * page's own background, quiet group names, a soft fill on the current page,
 * no edge line. Icons show only in the collapsed rail, where words don't fit.
 */
const ITEM =
	"h-8 rounded-lg px-3 text-[15px] text-foreground/80 tracking-[-0.01em] hover:bg-foreground/[0.04] hover:text-foreground active:bg-foreground/[0.06] data-active:bg-foreground/[0.07] data-active:font-medium data-active:text-foreground";
const ICON = "hidden group-data-[collapsible=icon]:block";

export function AdminSidebar({ role }: { role: string }) {
	const pathname = usePathname();
	const { isMobile } = useSidebar();
	const flags = useFlags();
	const groups = visibleAdminNavGroups(role, flags);
	const activeHref = activeAdminHref(pathname);
	const { data: queues } = useStaffQueues();

	// Below `md` the bottom tab bar (admin-bottom-tabs.tsx) is the console's
	// navigation: no drawer copy of the sidebar there.
	if (isMobile) {
		return null;
	}

	return (
		<Sidebar
			className="**:data-[sidebar=sidebar]:bg-background border-r-0"
			collapsible="icon"
			variant="sidebar"
		>
			<SidebarHeader className="h-14 justify-center px-3">
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton
							className="hover:bg-foreground/[0.04] rounded-xl"
							render={<Link href="/admin" />}
							size="lg"
							tooltip="Staff console"
						>
							<LogoMark className="size-7 shrink-0" small />
							<span className="grid leading-tight">
								<span className="text-[15px] font-semibold">Staff console</span>
								<span className="text-foreground/45 text-[13px]">
									{ROLE_LABEL[role] ?? role}
								</span>
							</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
			</SidebarHeader>
			<SidebarContent className="gap-0 [mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)] px-1 pb-6">
				{/* Landmark for the menu groups; `contents` keeps the flex layout. */}
				<nav aria-label="Staff console" className="contents">
					{groups.map((group) => (
						<SidebarGroup className="py-1.5" key={group.title}>
							<SidebarGroupLabel className="text-foreground/45 h-7 px-3 text-[13px] font-normal">
								{group.title}
							</SidebarGroupLabel>
							<SidebarMenu className="gap-0">
								{group.items.map((item) => {
									const waiting = item.queue ? (queues?.[item.queue] ?? 0) : 0;
									return (
										<SidebarMenuItem key={item.href}>
											<SidebarMenuButton
												className={ITEM}
												isActive={item.href === activeHref}
												render={<Link href={item.href} />}
												tooltip={
													waiting > 0
														? `${item.title}: ${waiting} waiting`
														: item.title
												}
											>
												<item.icon className={ICON} />
												<span>{item.title}</span>
											</SidebarMenuButton>
											{waiting > 0 ? (
												<SidebarMenuBadge className="text-warning peer-hover/menu-button:text-warning peer-data-active/menu-button:text-warning top-1.5 right-2 text-[13px] font-semibold">
													<span className="sr-only">Waiting: </span>
													{waiting > 99 ? "99+" : String(waiting)}
												</SidebarMenuBadge>
											) : null}
										</SidebarMenuItem>
									);
								})}
							</SidebarMenu>
						</SidebarGroup>
					))}
				</nav>
			</SidebarContent>
			<SidebarFooter>
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton
							className="text-foreground/55 hover:text-foreground h-8 rounded-lg px-3 text-[15px] hover:bg-transparent"
							render={<Link href="/" />}
							tooltip="Back to site"
						>
							<ArrowLeftIcon className={ICON} />
							<span>Back to titan.tf</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
			</SidebarFooter>
			<SidebarRail />
		</Sidebar>
	);
}
