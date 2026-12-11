"use client";

import { useSidebar } from "@hype/ui/components/sidebar/provider";
import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	BellIcon,
	HouseIcon,
	MenuIcon,
	SearchIcon,
	ZapIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { ClassSilhouette } from "@/components/core/class-avatar";
import { RingingBell, useRises } from "@/components/core/micro/ringing-bell";
import { isActivePath, isNavVisible, navGroups, PLAY_HREF } from "@/config/nav";
import type { NavItem } from "@/config/nav-types";
import { useSectionOpen } from "@/hooks/use-feature-switches";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { smallAvatar } from "@/lib/avatar";
import type { NewBadgeId } from "@/lib/new-badges/registry";

import { NewBadge } from "./new-badge";
import { SteamSignInButton } from "./steam-sign-in-button";

interface Tab {
	href: Route;
	icon: LucideIcon;
	title: string;
}

const HOME: Tab = { href: "/", icon: HouseIcon, title: "Home" };
const SEARCH: Tab = { href: "/search", icon: SearchIcon, title: "Search" };
const ALERTS: Tab = {
	href: "/notifications",
	icon: BellIcon,
	title: "Notifications",
};

/**
 * The menu's rows that carry a "New" badge: the menu button carries a dot
 * while one the viewer can see still shows.
 */
const NEW_ROWS: (NavItem & { newBadge: NewBadgeId })[] = navGroups.flatMap(
	(group) =>
		group.items.flatMap((item) =>
			!item.external && item.newBadge
				? [{ ...item, newBadge: item.newBadge }]
				: []
		)
);

/** A tab: the tap target is the whole slot, the shape is the pill inside it. */
const ITEM =
	"group relative flex h-14 min-w-0 flex-1 items-center justify-center outline-none";
const PILL =
	"flex h-11 w-full max-w-16 items-center justify-center rounded-full transition-[background-color,scale] duration-200 group-focus-visible:ring-2 group-focus-visible:ring-ring group-active:scale-90";

/** The signed-in player's picture, or their class silhouette without one. */
function AccountPicture({
	avatar,
	name,
}: {
	avatar: string | undefined;
	name: string;
}) {
	if (!avatar) {
		return <ClassSilhouette className="size-8" seed={name} />;
	}
	return (
		<span
			aria-hidden="true"
			className="block size-8 rounded-full bg-brand bg-center bg-cover"
			style={{ backgroundImage: `url("${avatar}")` }}
		/>
	);
}

/**
 * The signed-out second slot on the right, where the avatar sits once signed
 * in: the Steam sign-in as the same slot and pill as every tab, filled in the
 * brand colour, so both halves of the bar hold two equal buttons. The name
 * stays in words for screen readers; the drawer has the full-width button.
 * While the account loads, a quiet pill holds the slot.
 */
function SignedOutSlot({ pending }: { pending: boolean }) {
	if (pending) {
		return (
			<span aria-hidden="true" className={ITEM}>
				<span className={cn(PILL, "bg-foreground/5")} />
			</span>
		);
	}
	return (
		<span className={ITEM}>
			<SteamSignInButton
				className={cn(
					PILL,
					"bg-brand p-0 text-brand-foreground hover:bg-brand/90 [&>svg]:size-6"
				)}
				label="Sign in with Steam"
				labelClassName="sr-only"
				size="lg"
			/>
		</span>
	);
}

/** The bell: it rings and its dot pops when a notification arrives. */
function AlertsGlyph({ active, unread }: { active: boolean; unread: number }) {
	const rises = useRises(unread);
	return (
		<span className="relative">
			<RingingBell
				className={cn(
					"size-6",
					active ? "text-foreground" : "text-foreground/75"
				)}
				strokeWidth={active ? 2.4 : 1.8}
				unread={unread}
			/>
			{unread > 0 ? (
				<span
					aria-hidden="true"
					className={cn(
						"badge-pop absolute -top-1 -right-1.5 size-2.5 rounded-full bg-brand ring-2",
						active ? "ring-background" : "ring-muted"
					)}
					data-pop={rises > 0 ? "" : undefined}
					key={rises}
				/>
			) : null}
		</span>
	);
}

/**
 * The phone's only navigation bar (below `md`): there is no header. It floats
 * over the page as a pill, clear of the screen edge and the home indicator.
 * Servers is the raised lightning button in the middle, like the centre
 * button on jiaweing.com: a solid ink circle that stands out of the bar, cut
 * out from it by a ring of page colour. Two equal halves sit beside it.
 * Signed in: Home and Search, then Notifications and the avatar, which opens
 * the drawer with the full menu, the wallet and the account. Signed out:
 * Home and Search, then the menu and a Steam sign-in button of the same size
 * in the avatar's place, so the bar stays symmetrical. While no game server
 * is registered the server list is a 404: the raised button and the room it
 * takes are gone, and the two halves meet in the middle.
 * Its height is `--shell-chrome` in app/(site)/layout.tsx.
 */
export function BottomTabs() {
	const pathname = usePathname();
	const { data: me, isPending } = useMe();
	const { openMobile, setOpenMobile } = useSidebar();
	const unread = me?.unreadNotifications ?? 0;
	const avatar = smallAvatar(me?.user.image);
	const serversOpen = useSectionOpen(PLAY_HREF);
	const serversActive = !openMobile && isActivePath(pathname, PLAY_HREF);
	const flags = useFlags();
	const newRows = NEW_ROWS.filter((item) =>
		isNavVisible(item, me?.user ?? null, flags)
	);

	const renderTab = (tab: Tab) => {
		const active = !openMobile && isActivePath(pathname, tab.href);
		return (
			<Link
				aria-current={active ? "page" : undefined}
				aria-label={tab.title}
				className={ITEM}
				href={tab.href}
				key={tab.href}
			>
				<span className={cn(PILL, active && "bg-background")}>
					{tab === ALERTS ? (
						<AlertsGlyph active={active} unread={unread} />
					) : (
						<tab.icon
							aria-hidden="true"
							className={cn(
								"size-6",
								active ? "text-foreground" : "text-foreground/75"
							)}
							strokeWidth={active ? 2.4 : 1.8}
						/>
					)}
				</span>
			</Link>
		);
	};

	return (
		<nav
			aria-label="Main"
			className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden"
			data-quiet-bar=""
		>
			{/* The nav colour from Settings paints this pill (src/navbar.css). */}
			<div
				className="pointer-events-auto relative flex h-14 w-full max-w-md items-center rounded-full bg-muted/55 px-1.5 shadow-[0_10px_30px_-8px_rgb(0_0_0/0.28)] backdrop-blur-xl backdrop-saturate-150 dark:shadow-[0_12px_32px_-6px_rgb(0_0_0/0.7)]"
				data-navbar-surface="bar"
			>
				<div className="flex min-w-0 flex-1 items-center">
					{renderTab(HOME)}
					{renderTab(SEARCH)}
				</div>
				{serversOpen ? (
					// The room the raised Servers button takes in the middle.
					<div aria-hidden="true" className="w-[4.75rem] shrink-0" />
				) : null}
				<div className="flex min-w-0 flex-1 items-center">
					{me ? renderTab(ALERTS) : null}
					<button
						aria-expanded={openMobile}
						aria-label={me ? "Menu and account" : "Menu"}
						className={ITEM}
						onClick={() => setOpenMobile(true)}
						type="button"
					>
						<span className={cn(PILL, openMobile && "bg-background")}>
							<span className="relative">
								{me ? (
									<AccountPicture avatar={avatar} name={me.user.name} />
								) : (
									<MenuIcon
										aria-hidden="true"
										className="size-6 text-foreground/75"
										strokeWidth={1.8}
									/>
								)}
								{/* A row of the menu is new: the dot of the bell, in the same
								    place. One per badge, stacked, so it goes once all are opened. */}
								{newRows.map((item) => (
									<NewBadge
										className={cn(
											"absolute -top-1 -right-1.5 ring-2",
											openMobile ? "ring-background" : "ring-muted"
										)}
										id={item.newBadge}
										key={item.newBadge}
										look="dot"
									/>
								))}
							</span>
						</span>
					</button>
					{me ? null : <SignedOutSlot pending={isPending} />}
				</div>
				{serversOpen ? (
					<Link
						aria-current={serversActive ? "page" : undefined}
						aria-label="Servers"
						className="group absolute top-0 left-1/2 grid size-[3.75rem] -translate-x-1/2 -translate-y-[38%] place-items-center rounded-full bg-foreground text-background shadow-[0_8px_20px_-6px_rgb(0_0_0/0.45)] outline-none transition-transform duration-200 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-4 active:scale-90"
						href={PLAY_HREF}
					>
						<ZapIcon
							aria-hidden="true"
							className={cn(
								"size-7 transition-transform duration-200 group-active:-rotate-12",
								serversActive && "fill-current"
							)}
							strokeWidth={serversActive ? 2.2 : 2}
						/>
					</Link>
				) : null}
			</div>
		</nav>
	);
}
