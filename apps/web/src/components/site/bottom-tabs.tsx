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

import { countWords, RowCount } from "@/components/site/nav-row";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { isActivePath, PLAY_HREF } from "@/config/nav";
import { useHydrated } from "@/hooks/use-hydrated";
import { useMe } from "@/hooks/use-me";
import { useNavMarks } from "@/hooks/use-nav-marks";
import { useNavPlaces } from "@/hooks/use-nav-places";
import { useT } from "@/i18n/provider";
import { FESTIVE_NAV, festiveNavAt } from "@/lib/festive-nav";
import { optionalPart } from "@/lib/optional-part";
import { IntentLink } from "./intent-link";
import { NewInMenu } from "./new-badge";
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

const PicturePlace = () => (
	<span
		aria-hidden="true"
		className="block size-8 rounded-full bg-foreground/10"
	/>
);

// The signed-in player's picture with hat, frame, backdrop and streak (#1604):
// loaded only when signed in, so signed-out visitors never download flair art.
const PhoneAccountPicture = dynamic(
	() =>
		optionalPart(
			import("./phone-account-picture").then((m) => m.PhoneAccountPicture),
			PicturePlace
		),
	{
		loading: () => <PicturePlace />,
	}
);

/**
 * The signed-out second slot on the right, where the avatar sits once signed
 * in: the Steam sign-in as the same slot and pill as every tab, filled in the
 * brand colour, so both halves of the bar hold two equal buttons. The name
 * stays in words for screen readers; the drawer has the full-width button.
 * While the account loads, a quiet pill holds the slot.
 */
function SignedOutSlot({ pending }: { pending: boolean }) {
	const t = useT();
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
				label={t("Sign in with Steam")}
				labelClassName="sr-only"
				size="lg"
			/>
		</span>
	);
}

/** The bell when its chunk does not load: the way to the full page (#3456). */
function BellLink() {
	const t = useT();
	return (
		<IntentLink
			aria-label={t("Notifications")}
			className={ITEM}
			href="/notifications"
		>
			<PhoneBarFace>
				<PhoneBarIcon icon={BellIcon} />
			</PhoneBarFace>
		</IntentLink>
	);
}

// The bell opens its list as a drawer: the dialog and the list load only for
// a signed-in viewer, never with the shell everyone loads. Until then the
// same bell holds the slot.
const PhoneBell = dynamic(
	() =>
		optionalPart(
			import("./phone-bell").then((m) => m.PhoneBell),
			BellLink
		),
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
	const t = useT();
	const pathname = usePathname();
	const { data: me, isPending } = useMe();
	const { openMobile, setOpenMobile } = useSidebar();
	const unread = me?.unreadNotifications ?? 0;
	const serversActive = !openMobile && isActivePath(pathname, PLAY_HREF);
	const { rows } = useNavPlaces();
	const menuRows = [...rows("main"), ...rows("menu")];
	// Everything new or to claim in the rows the player kept, as one number
	// (#1559); the "New" dot of a section only shows while there is none.
	const hydrated = useHydrated();
	const festive = hydrated
		? festiveNavAt(Date.now()).map((id) => FESTIVE_NAV[id])
		: [];
	const { claim, count, why } = useNavMarks()([
		...festive,
		...menuRows.map((row) => row.entry),
	]);
	const marked = claim || count > 0;
	const menuName = me ? t("Menu and account") : t("Menu");

	const renderTab = (tab: Tab) => {
		const active = !openMobile && isActivePath(pathname, tab.href);
		return (
			<IntentLink
				aria-current={active ? "page" : undefined}
				aria-label={t(tab.title)}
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
		<PhoneBar label={t("Main")}>
			<div className="flex min-w-0 flex-1 items-center">
				{renderTab(HOME)}
				{renderTab(SEARCH)}
			</div>
			{/* The room the raised Servers button takes in the middle. */}
			<div aria-hidden="true" className="w-19 shrink-0" />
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
						marked ? `${menuName}, ${countWords(count, claim, why)}` : menuName
					}
					className={ITEM}
					data-phone-menu=""
					onClick={() => setOpenMobile(true)}
					type="button"
				>
					<PhoneBarFace active={openMobile}>
						{me ? (
							<PhoneAccountPicture me={me} />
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
							why={why}
						/>
						{/* A row of the menu is new: the dot of the bell, in the same
						    place. It goes once all of them were opened. */}
						{marked ? null : (
							<NewInMenu
								className={cn(
									"absolute -top-1 -right-1.5 ring-2",
									openMobile ? "ring-background" : "ring-muted"
								)}
								rows={menuRows}
							/>
						)}
					</PhoneBarFace>
				</button>
				{me ? null : <SignedOutSlot pending={isPending} />}
			</div>
			<IntentLink
				aria-current={serversActive ? "page" : undefined}
				aria-label={t("Servers")}
				className="group absolute top-0 left-1/2 grid size-15 -translate-x-1/2 -translate-y-[38%] place-items-center rounded-full bg-foreground text-background shadow-[0_8px_20px_-6px_rgb(0_0_0/0.45)] outline-none transition-transform duration-200 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-4 active:scale-90"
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
