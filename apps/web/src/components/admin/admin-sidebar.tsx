"use client";

import type { StaffQueues } from "@hype/contracts/staff-queues";
import { useSidebar } from "@hype/ui/components/sidebar/provider";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { AdminNavGroup } from "@/components/admin/admin-nav-group";
import { IntentLink } from "@/components/site/intent-link";
import { LogoMark } from "@/components/site/logo";
import { ICON_BOX, order, RowIcon, rowClass } from "@/components/site/nav-row";
import { RailNotifications } from "@/components/site/rail-notifications";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { visibleAdminNavGroups } from "@/config/admin-nav";
import { activeAdminHref } from "@/config/admin-nav-active";
import { consoleName } from "@/config/console-name";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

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

/** The account button's circle while the viewer or its chunk loads. */
function AccountLoading() {
	return (
		<LoadingPart label="Loading your account" loading>
			<div className="size-12 rounded-full" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

// The account menu is the site rail's own, in its own chunk as there.
const UserMenu = dynamic(
	() => import("@/components/site/user-menu").then((m) => m.UserMenu),
	{ loading: AccountLoading }
);

/**
 * The site rail's account row: account menu, then the bell (#742). The menu
 * holds the site's "Keep sidebar open" switch, which keeps this rail open too.
 */
function AccountRow() {
	const pathname = usePathname();
	const { data: me, isPending } = useMe();
	if (isPending) {
		return <AccountLoading />;
	}
	if (!me) {
		return null;
	}
	return (
		<div className="relative" data-rail-account="">
			<UserMenu me={me} variant="row" />
			<RailNotifications pathname={pathname} unread={me.unreadNotifications} />
		</div>
	);
}

/**
 * The staff console's navigation is the site's rail (app-sidebar.tsx,
 * src/rail.css): an icon column on the page's background that opens on
 * hover or keyboard focus, with the same rows, icons, current-section pill,
 * trees and hover flyouts. Kept open or not is the site's own saved setting
 * (RailSidebarProvider): the account menu's "Keep sidebar open" switch and
 * Ctrl/Cmd+B work here as on the site, and one choice holds for both (#1333).
 * Each staff section is a row (admin-nav-group.tsx); "Back to titan.tf" is
 * a row of the same kind right under Support, and the foot holds the
 * account row. Below `md` the bottom tab bar (admin-bottom-tabs.tsx) stands
 * in for it, and its last slot opens the site's phone drawer (AdminDrawer).
 */
export function AdminSidebar({ role }: { role: string }) {
	const pathname = usePathname();
	const { isMobile, open } = useSidebar();
	const flags = useFlags();
	const groups = visibleAdminNavGroups(role, flags);
	const activeHref = activeAdminHref(pathname);
	const { data: queues } = useStaffQueues();
	const name = consoleName(role);

	if (isMobile) {
		return (
			<AdminDrawer
				activeHref={activeHref}
				groups={groups}
				name={name}
				queues={queues}
			/>
		);
	}

	return (
		<div className="rail-room hidden md:block">
			<div
				className="rail fixed inset-y-0 left-0 z-30 flex flex-col"
				data-kept-open={open || undefined}
				// The nav colour from Settings paints this column (src/navbar.css).
				data-navbar-surface="rail"
			>
				<div className="flex h-20 shrink-0 items-center">
					<IntentLink
						aria-label={name}
						className="flex items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
						href="/admin"
					>
						<span className="grid size-12 shrink-0 place-items-center">
							<LogoMark className="size-11" small />
						</span>
						<span
							aria-hidden="true"
							className="rail-label grid gap-1 pr-2 pl-2.5"
						>
							<span className="font-black font-display text-[1.4rem] text-foreground uppercase leading-none">
								Titan
							</span>
							<span className="font-bold font-display text-[11px] text-muted-foreground uppercase leading-none tracking-[0.1em]">
								{name}
							</span>
						</span>
					</IntentLink>
				</div>
				{/* As in the site rail: the menu sits in the middle, `my-auto`
				    keeps its top reachable when a short window makes it scroll,
				    and `rail-scroll` fades the edge with more rows past it. */}
				<div className="rail-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain">
					<nav
						aria-label={name}
						className="my-auto flex flex-col [[data-quiet]_&]:my-0"
					>
						<ul className="space-y-0.5">
							{groups.map((group, index) => (
								<AdminNavGroup
									activeHref={activeHref}
									group={group}
									index={index}
									key={group.title}
									pathname={pathname}
									queues={queues}
								/>
							))}
							{/* A row of the site rail's own kind, right under Support. */}
							<li>
								<IntentLink
									className={rowClass("rail")}
									href="/"
									style={order(groups.length)}
									title="Back to titan.tf"
								>
									<span className={ICON_BOX}>
										<RowIcon active={false} icon={ArrowLeftIcon} />
									</span>
									<span className="rail-label">Back to titan.tf</span>
								</IntentLink>
							</li>
						</ul>
					</nav>
				</div>
				<div className="shrink-0 py-3">
					<AccountRow />
				</div>
			</div>
		</div>
	);
}
