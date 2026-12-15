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
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
	type ComponentProps,
	type MouseEvent,
	type ReactNode,
	useId,
	useRef,
} from "react";

/** Hover this long before the card opens. */
const OPEN_DELAY_MS = 400;
/** Grace to move the pointer from the trigger onto the card. */
const CLOSE_DELAY_MS = 150;
/** Touch: hold this long to open the card instead of following the link. */
const LONG_PRESS_MS = 450;

const profileHoverHandle = createHoverCardHandle<string>();

// The card's content (queries, levels, follow) loads with the first card.
const ProfileHoverBody = dynamic(
	() => import("./profile-hover-body").then((m) => m.ProfileHoverBody),
	{ ssr: false }
);

/** The one shared card. Mount once, inside the query client. */
export function ProfileHoverCard() {
	return (
		<HoverCard handle={profileHoverHandle}>
			{({ payload }) => (
				<HoverCardContent
					align="start"
					className="w-72 rounded-2xl p-4 shadow-lg"
					sideOffset={8}
				>
					{payload ? <ProfileHoverBody steamId={payload} /> : null}
				</HoverCardContent>
			)}
		</HoverCard>
	);
}

/** Long-press on touch opens the card; the tap that ends it does not navigate. */
function useLongPress(triggerId: string) {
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
			}
		},
		onContextMenu: (event: MouseEvent) => {
			if (opened.current || timer.current !== null) {
				event.preventDefault();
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
				profileHoverHandle.open(triggerId);
			}, LONG_PRESS_MS);
		},
	};
}

type PlayerLinkProps = Omit<ComponentProps<typeof Link>, "href"> & {
	children: ReactNode;
	/** Defaults to the player's profile. */
	href?: Route;
	steamId: string;
};

/**
 * A link to a player (avatar, name or both) that opens their profile card on
 * hover, keyboard focus or long-press. Use it wherever a player links to
 * their profile, but not inside another card's link or the item hover card.
 */
export function PlayerLink({
	children,
	className,
	href,
	prefetch = false,
	steamId,
	...props
}: PlayerLinkProps) {
	const id = useId();
	const press = useLongPress(id);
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
					href={((href as string | undefined) ?? `/u/${steamId}`) as Route}
					prefetch={prefetch}
				/>
			}
			{...press}
		>
			{children}
		</HoverCardTrigger>
	);
}
