"use client";

import { Avatar, AvatarFallback } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import { type LucideIcon, UserRoundIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import type { NotificationActor } from "@/components/core/types";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { RelativeTime } from "@/components/site/relative-time";
import { PlayerLink } from "@/components/social/profile-hover";
// The player side of a notification row: the actor's face with the type
// icon on its corner, the stacked faces of a grouped row, and the message
// with the name(s) linked. Every face and name of a known player opens the
// shared profile hover card; a gone player gets a plain face and no link.
import { formatNumber } from "@/lib/format";
import type { KnownActor, NotificationEntry } from "./notification-groups";
import type { NotificationText } from "./notification-text";

/** Links inside a row sit above the row's own full-size link. */
const ABOVE_ROW = "pointer-events-auto relative z-10";

function Face({
	actor,
	className,
}: {
	actor: NotificationActor | null;
	className?: string;
}) {
	return actor?.steamId ? (
		<PlayerPicture
			className={className}
			player={{ ...actor, name: actor.name ?? actor.steamId }}
		/>
	) : (
		<Avatar className={className}>
			<AvatarFallback>
				<UserRoundIcon aria-hidden="true" className="size-1/2" />
			</AvatarFallback>
		</Avatar>
	);
}

/**
 * The lead face of a row: the actor's avatar with the notification type as
 * a small badge on its lower right corner.
 */
export function ActorFace({
	actor,
	badgeClassName,
	badgeStyle,
	className,
	icon: Icon,
	named,
	onFollow,
}: {
	actor: NotificationActor;
	/** Colours of the type badge; its fill ring takes the row's surface. */
	badgeClassName: string;
	badgeStyle?: CSSProperties;
	className: string;
	icon: LucideIcon;
	/**
	 * The message links the name too; then the face is a mouse-only
	 * duplicate, else it is the one link to the profile.
	 */
	named: boolean;
	/** Called when a player link is followed (the popover closes). */
	onFollow?: () => void;
}) {
	const face = <Face actor={actor} className={cn("size-full", className)} />;
	return (
		<span className={cn("relative mt-0.5 block shrink-0", className)}>
			{actor.steamId ? (
				<PlayerLink
					aria-hidden={named || undefined}
					aria-label={named ? undefined : `${actor.name ?? "Player"}'s profile`}
					className={cn(ABOVE_ROW, "block rounded-full")}
					onClick={onFollow}
					steamId={actor.steamId}
					tabIndex={named ? -1 : undefined}
				>
					{face}
				</PlayerLink>
			) : (
				face
			)}
			<span
				aria-hidden="true"
				className={cn(
					"pointer-events-none absolute -right-1 -bottom-1 z-10 flex size-[18px] items-center justify-center rounded-full ring-2",
					badgeClassName
				)}
				style={badgeStyle}
			>
				<Icon className="size-[11px]" strokeWidth={2.5} />
			</span>
		</span>
	);
}

/** Up to three overlapping faces of a grouped row, newest first. */
export function ActorStack({
	actors,
	onFollow,
	ringClassName,
}: {
	actors: KnownActor[];
	onFollow?: () => void;
	/** Fill ring between faces, the colour of the row's surface. */
	ringClassName: string;
}) {
	return (
		<span className="mb-1 flex -space-x-2">
			{actors.slice(0, 3).map((actor, index) => (
				<PlayerLink
					aria-hidden="true"
					className={cn(ABOVE_ROW, "block rounded-full ring-2", ringClassName)}
					key={actor.steamId}
					onClick={onFollow}
					steamId={actor.steamId}
					style={{ zIndex: 13 - index }}
					tabIndex={-1}
				>
					<Face actor={actor} className="size-6" />
				</PlayerLink>
			))}
		</span>
	);
}

const nameOf = (actor: KnownActor) => actor.name ?? "A player";

function NameLink({
	actor,
	onFollow,
}: {
	actor: KnownActor;
	onFollow?: () => void;
}) {
	return (
		<>
			<PlayerLink
				className={cn(
					ABOVE_ROW,
					"font-semibold text-foreground underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
				)}
				onClick={onFollow}
				steamId={actor.steamId}
			>
				{nameOf(actor)}
			</PlayerLink>{" "}
			<PlayerLevel className="align-middle" steamId={actor.steamId} />
		</>
	);
}

/** The players who lead a row: "Ana", "Ana and Bo", "Ana and 3 others". */
function PlayerNames({
	actors,
	onFollow,
}: {
	actors: KnownActor[];
	onFollow?: () => void;
}) {
	const [first, second] = actors;
	if (!first) {
		return null;
	}
	const others = actors.length - 1;
	let more: ReactNode = null;
	if (others === 1 && second) {
		more = (
			<>
				{" and "}
				<NameLink actor={second} onFollow={onFollow} />
			</>
		);
	} else if (others > 1) {
		more = (
			<span className="font-semibold text-foreground">
				{` and ${formatNumber(others)} others`}
			</span>
		);
	}
	return (
		<>
			<NameLink actor={first} onFollow={onFollow} />
			{more}
		</>
	);
}

const SIZES = {
	page: { detail: "text-sm", line: "text-[15px]" },
	popover: { detail: "text-xs", line: "text-sm" },
} as const;

/**
 * The text of a row, the same for every type: who (bold, linked to their
 * profile) and what they did, the time on the right, then the quote or
 * other detail as a muted second line. Both lines stop at two lines with an
 * ellipsis.
 */
export function NotificationBody({
	entry,
	onFollow,
	ringClassName,
	sentence,
	size,
	text = (s) => s,
}: {
	entry: NotificationEntry;
	onFollow?: () => void;
	/** Fill ring of the stacked faces, the colour of the row's surface. */
	ringClassName: string;
	sentence: NotificationText;
	size: keyof typeof SIZES;
	/** Renders plain text runs (the page marks search words). */
	text?: (s: string) => ReactNode;
}) {
	const { lead } = sentence;
	const n = entry.item;
	let who: ReactNode;
	if (lead.kind === "players") {
		who = <PlayerNames actors={entry.actors} onFollow={onFollow} />;
	} else {
		who = (
			<span className="font-semibold text-foreground">
				{text(lead.kind === "name" ? lead.name : lead.title)}
			</span>
		);
	}
	return (
		<span className="block min-w-0 flex-1">
			{entry.actors.length > 1 ? (
				<ActorStack
					actors={entry.actors}
					onFollow={onFollow}
					ringClassName={ringClassName}
				/>
			) : null}
			<span className="flex items-baseline gap-2">
				<span
					className={cn(
						"line-clamp-2 min-w-0 flex-1 break-words leading-snug",
						SIZES[size].line,
						entry.read ? "text-foreground/80" : "text-foreground"
					)}
				>
					{who}
					{sentence.action ? <> {text(sentence.action)}</> : null}
				</span>
				<RelativeTime
					className="shrink-0 text-muted-foreground text-xs"
					date={n.createdAt}
					withTitle
				/>
			</span>
			{sentence.detail ? (
				<span
					className={cn(
						"mt-0.5 line-clamp-2 break-words text-muted-foreground leading-snug",
						SIZES[size].detail
					)}
				>
					{text(sentence.detail)}
				</span>
			) : null}
		</span>
	);
}
