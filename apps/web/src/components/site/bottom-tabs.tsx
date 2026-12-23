"use client";

import { useSidebar } from "@hype/ui/components/sidebar/provider";
import { cn } from "@hype/ui/lib/utils";
import {
	BellIcon,
	HouseIcon,
	type LucideIcon,
	MenuIcon,
	SearchIcon,
	ZapIcon,
} from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { ClassSilhouette } from "@/components/core/class-avatar";
import { countWords, RowCount } from "@/components/site/nav-row";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { MAIN_TABS } from "@/config/main-tabs";
import { isActivePath, isNavVisible, navGroups, PLAY_HREF } from "@/config/nav";
import type { NavEntry, NavItem } from "@/config/nav-types";
import { useFlags } from "@/hooks/use-flags";
import { useHydrated } from "@/hooks/use-hydrated";
import { useMe } from "@/hooks/use-me";
import { useNavMarks } from "@/hooks/use-nav-marks";
import { useNavPlaces } from "@/hooks/use-nav-places";
import { smallAvatar } from "@/lib/avatar";
import { FESTIVE_NAV, festiveNavAt } from "@/lib/festive-nav";
import { navId } from "@/lib/nav-layout";
import type { NewBadgeId } from "@/lib/new-badges/registry";
import { viewerOf } from "@/lib/staff-role";
import { IntentLink } from "./intent-link";
import { NewBadge } from "./new-badge";
import {
	PHONE_BAR_ITEM as ITEM,
	PhoneBar,
	PhoneBarFace,
	PhoneBarIcon,
	PHONE_BAR_PILL as PILL,
} from "./phone-bar";

interface Tab {
	href: Route;
	icon: LucideIcon;
	title: string;
}

const HOME: Tab = { href: "/", icon: HouseIcon, title: "Home" };
const SEARCH: Tab = { href: "/search", icon: SearchIcon, title: "Search" };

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

// The bell opens its list as a drawer: the dialog and the list load only for
// a signed-in viewer, never with the shell everyone loads. Until then the
// same bell holds the slot.
const PhoneBell = dynamic(
	() => import("./phone-bell").then((m) => m.PhoneBell),
	{
		loading: () => (
			<span aria-hidden="true" className={ITEM}>
				<PhoneBarFace>
					<PhoneBarIcon icon={BellIcon} />
				</PhoneBarFace>
			</span>
		),
	}
);

/**
 * The phone's only navigation bar (below `md`): there is no header. It floats
 * over the page as a pill, clear of the screen edge and the home indicator.
 * Servers is the raised lightning button in the middle, like the centre
 * button on jiaweing.com: a solid ink circle that stands out of the bar, cut
 * out from it by a ring of page colour. Two equal halves sit beside it.
 * Signed in: Home and Search, then the bell (its list opens as a drawer from
 * the bottom, phone-bell.tsx) right beside the avatar, which opens the
 * drawer with the full menu, the wallet and the account. Signed out:
 * Home and Search, then the menu and a Steam sign-in button of the same size
 * in the avatar's place, so the bar stays symmetrical. The raised button is
 * always there, as the rail's Play is: with no game server listed /servers
 * opens on the lobby's "no game server is up" panel.
 * The pill, the slots and their icons are shared with the staff console's bar
 * (phone-bar.tsx). Its height is `--shell-chrome` in app/(site)/layout.tsx.
 */
export function BottomTabs() {
	const pathname = usePathname();
	const { data: me, isPending } = useMe();
	const { openMobile, setOpenMobile } = useSidebar();
	const unread = me?.unreadNotifications ?? 0;
	const avatar = smallAvatar(me?.user.image);
	const serversActive = !openMobile && isActivePath(pathname, PLAY_HREF);
	const flags = useFlags();
	const { isHidden } = useNavPlaces();
	const inMenu = (item: NavEntry) =>
		isNavVisible(item, viewerOf(me), flags) && !isHidden(navId(item.href));
	// Everything new or to claim in the menu, as one number (#1559); the "New"
	// dot of a section only shows while there is none.
	const hydrated = useHydrated();
	const festive = hydrated
		? festiveNavAt(Date.now()).map((id) => FESTIVE_NAV[id])
		: [];
	const { claim, count } = useNavMarks()([
		...festive,
		...MAIN_TABS,
		...navGroups.flatMap((group) => group.items).filter(inMenu),
	]);
	const marked = claim || count > 0;
	const newRows = marked ? [] : NEW_ROWS.filter(inMenu);
	const menuName = me ? "Menu and account" : "Menu";

	const renderTab = (tab: Tab) => {
		const active = !openMobile && isActivePath(pathname, tab.href);
		return (
			<IntentLink
				aria-current={active ? "page" : undefined}
				aria-label={tab.title}
				className={ITEM}
				href={tab.href}
				key={tab.href}
			>
				<PhoneBarFace active={active}>
					<PhoneBarIcon active={active} icon={tab.icon} />
				</PhoneBarFace>
			</IntentLink>
		);
	};

	return (
		<PhoneBar label="Main">
			<div className="flex min-w-0 flex-1 items-center">
				{renderTab(HOME)}
				{renderTab(SEARCH)}
			</div>
			{/* The room the raised Servers button takes in the middle. */}
			<div aria-hidden="true" className="w-[4.75rem] shrink-0" />
			<div className="flex min-w-0 flex-1 items-center">
				{me ? (
					<PhoneBell
						active={!openMobile && isActivePath(pathname, "/notifications")}
						item={ITEM}
						pill={PILL}
						unread={unread}
					/>
				) : null}
				<button
					aria-expanded={openMobile}
					aria-label={
						marked ? `${menuName}, ${countWords(count, claim)}` : menuName
					}
					className={ITEM}
					onClick={() => setOpenMobile(true)}
					type="button"
				>
					<PhoneBarFace active={openMobile}>
						{me ? (
							<AccountPicture avatar={avatar} name={me.user.name} />
						) : (
							<PhoneBarIcon active={openMobile} icon={MenuIcon} />
						)}
						<RowCount
							claim={claim}
							className={cn(
								"absolute -top-1.5 -right-2 ring-2",
								openMobile ? "ring-background" : "ring-muted"
							)}
							count={count}
						/>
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
					</PhoneBarFace>
				</button>
				{me ? null : <SignedOutSlot pending={isPending} />}
			</div>
			<IntentLink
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
			</IntentLink>
		</PhoneBar>
	);
}
