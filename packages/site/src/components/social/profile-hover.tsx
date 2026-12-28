"use client";

// Profile hover cards (like X): hover a player's avatar or name, focus it with
// the keyboard, or long-press it on a phone, and their card opens. One card
// is mounted for the whole site (`ProfileHoverCard`, in the providers); every
// `PlayerLink` is a trigger for it and passes its SteamID as the payload.
import {
	createHoverCardHandle,
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "@hype/ui/components/hover-card";
import { PHONE_QUERY } from "@hype/ui/lib/phone";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
	type ComponentProps,
	type MouseEvent,
	type ReactNode,
	useEffect,
	useId,
	useRef,
} from "react";
import { optionalPart } from "@/lib/optional-part";
import { touchOpen } from "@/lib/touch-open";

import { openPlayerMenu } from "./player-menu-store";
import { openProfileSheet } from "./profile-sheet-store";

/** Hover this long before the card opens. */
const OPEN_DELAY_MS = 400;
/** Grace to move the pointer from the trigger onto the card. */
const CLOSE_DELAY_MS = 150;
/** Touch: hold this long to open the card instead of following the link. */
const LONG_PRESS_MS = 450;

const profileHoverHandle = createHoverCardHandle<string>();
/** A card that a long press opened stays when the finger lifts (#2874). */
const profileTouch = touchOpen();

/** The card says so when its content does not load; the link still works. */
function NoHoverBody() {
	return (
		<p className="p-4 text-muted-foreground text-sm">
			This card did not load. Open the profile instead.
		</p>
	);
}

// The card's content (queries, levels, follow) loads with the first card.
const ProfileHoverBody = dynamic(
	() =>
		optionalPart(
			import("./profile-hover-body").then((m) => m.ProfileHoverBody),
			NoHoverBody
		),
	{ ssr: false }
);

// On phones (PHONE_QUERY) the card opens as a bottom sheet.
// The phone sheet (#808) loads after the page, so it stays out of every
// page's first load; until then a long-press opens the card instead.
const ProfileSheet = dynamic(
	() => optionalPart(import("./profile-sheet").then((m) => m.ProfileSheet)),
	{ ssr: false }
);

/** The one shared card. Mount once, inside the query client. */
export function ProfileHoverCard() {
	const pathname = usePathname();
	// A card that opened while the next page loaded has lost its link, and
	// would stay in the corner of that page (#2631).
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new page closes the card.
	useEffect(() => {
		if (profileHoverHandle.isOpen) {
			profileHoverHandle.close();
		}
	}, [pathname]);
	return (
		<>
			<HoverCard
				handle={profileHoverHandle}
				onOpenChange={(open, details) => {
					if (profileTouch.stays(open, details.reason)) {
						details.cancel();
					}
				}}
			>
				{({ payload }) => (
					<HoverCardContent
						align="start"
						className="w-80 overflow-hidden rounded-2xl p-0 shadow-lg"
						sideOffset={8}
					>
						{payload ? <ProfileHoverBody steamId={payload} /> : null}
					</HoverCardContent>
				)}
			</HoverCard>
			<ProfileSheet />
		</>
	);
}

/**
 * Long-press on touch opens the card; the tap that ends it does not navigate.
 * A right-click opens the player menu (Shift keeps the browser's own menu).
 * With `tapOpensCard`, a plain tap on a phone opens the card as well.
 */
function usePlayerPress(
	triggerId: string,
	steamId: string,
	href: string,
	tapOpensCard: boolean
) {
	const timer = useRef<number | null>(null);
	const opened = useRef<boolean>(false);
	const cancel = () => {
		if (timer.current !== null) {
			window.clearTimeout(timer.current);
			timer.current = null;
		}
	};
	return {
		onClick: (event: MouseEvent) => {
			if (opened.current) {
				opened.current = false;
				event.preventDefault();
				return;
			}
			if (tapOpensCard && window.matchMedia(PHONE_QUERY).matches) {
				event.preventDefault();
				if (!openProfileSheet(steamId)) {
					profileHoverHandle.open(triggerId);
				}
			}
		},
		onContextMenu: (event: MouseEvent) => {
			if (opened.current || timer.current !== null) {
				event.preventDefault();
				return;
			}
			if (event.shiftKey || event.defaultPrevented) {
				return;
			}
			const at = { href, steamId, x: event.clientX, y: event.clientY };
			if (openPlayerMenu(at)) {
				event.preventDefault();
				profileHoverHandle.close();
			}
		},
		onTouchCancel: cancel,
		onTouchEnd: cancel,
		onTouchMove: cancel,
		onTouchStart: () => {
			opened.current = false;
			cancel();
			timer.current = window.setTimeout(() => {
				timer.current = null;
				opened.current = true;
				const phone = window.matchMedia(PHONE_QUERY).matches;
				if (!(phone && openProfileSheet(steamId))) {
					profileTouch.hold();
					profileHoverHandle.open(triggerId);
				}
			}, LONG_PRESS_MS);
		},
	};
}

type PlayerLinkProps = Omit<ComponentProps<typeof Link>, "href"> & {
	children: ReactNode;
	/** Defaults to the player's profile. */
	href?: Route;
	steamId: string;
	/**
	 * A tap on a phone opens the card instead of following the link (the
	 * staff lists, #1071: their name beside it is the link).
	 */
	tapOpensCard?: boolean;
};

/**
 * A link to a player (avatar, name or both) that opens their profile card on
 * hover, keyboard focus or long-press, and the player menu (player-menu.tsx)
 * on a right-click. Use it wherever a player links to
 * their profile, but not inside another card's link or the item hover card.
 */
export function PlayerLink({
	children,
	className,
	href,
	prefetch = false,
	steamId,
	tapOpensCard = false,
	...props
}: PlayerLinkProps) {
	const id = useId();
	const to = (href as string | undefined) ?? `/u/${steamId}`;
	const press = usePlayerPress(id, steamId, to, tapOpensCard);
	return (
		<HoverCardTrigger
			closeDelay={CLOSE_DELAY_MS}
			delay={OPEN_DELAY_MS}
			handle={profileHoverHandle}
			id={id}
			payload={steamId}
			render={
				<Link
					{...props}
					className={cn(
						"pointer-coarse:select-none [-webkit-touch-callout:none]",
						className
					)}
					href={to as Route}
					prefetch={prefetch}
				/>
			}
			{...press}
		>
			{children}
		</HoverCardTrigger>
	);
}
