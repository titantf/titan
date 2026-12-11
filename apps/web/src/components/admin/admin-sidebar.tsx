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
			className="border-r-0 **:data-[sidebar=sidebar]:bg-background"
			collapsible="icon"
			variant="sidebar"
		>
			<SidebarHeader className="h-14 justify-center px-3">
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton
							className="rounded-xl hover:bg-foreground/[0.04]"
							render={<Link href="/admin" />}
							size="lg"
							tooltip="Staff console"
						>
							<LogoMark className="size-7 shrink-0" small />
							<span className="grid leading-tight">
								<span className="font-semibold text-[15px]">Staff console</span>
								<span className="text-[13px] text-foreground/45">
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
						<SidebarGroup className="py-1.5" key={group.title}>
							<SidebarGroupLabel className="h-7 px-3 font-normal text-[13px] text-foreground/45">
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
												<SidebarMenuBadge className="top-1.5 right-2 font-semibold text-[13px] text-warning peer-hover/menu-button:text-warning peer-data-active/menu-button:text-warning">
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
							className="h-8 rounded-lg px-3 text-[15px] text-foreground/55 hover:bg-transparent hover:text-foreground"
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
