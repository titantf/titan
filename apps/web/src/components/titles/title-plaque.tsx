import {
	catalogueTitleGradient,
	titleGradientStyle,
} from "@hype/contracts/title-gradient";
import type {
	TitleCard,
	TitlePlayer,
	TitleRaceRow,
} from "@hype/contracts/titles";
import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { PlayerName } from "@/components/flair/player-name";
import { TAG_FILL_DARK, themed } from "@/components/name-tags/tag-style";
import { PlayerBadges } from "@/components/player/row-badges";
import { AuthorAvatar } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";

import { ChangesHands } from "./moves-in";
import { TitleGlyph, titleToneClass } from "./title-chip";

/** A face and a linked name, or the stand-in for a private profile. */
function Player({
	large = false,
	player,
}: {
	large?: boolean;
	player: TitlePlayer | null;
}) {
	if (!player) {
		return (
			<span className="flex min-w-0 items-center gap-2 text-muted-foreground">
				<span
					aria-hidden="true"
					className={cn(
						"grid shrink-0 place-items-center rounded-full bg-tint-strong",
						large ? "size-10" : "size-6"
					)}
				>
					<LockIcon className={large ? "size-4" : "size-3"} />
				</span>
				<span className={cn("truncate", large && "font-medium")}>
					A private player
				</span>
			</span>
		);
	}
	return (
		<PlayerLink
			className="flex min-w-0 items-center gap-2 rounded-md outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			steamId={player.steamId}
		>
			<AuthorAvatar
				author={{ ...player, plus: false }}
				className={large ? undefined : "size-6"}
				size={large ? "default" : "sm"}
			/>
			<PlayerName
				className={cn(
					"min-w-0 truncate",
					large ? "font-semibold" : "font-medium"
				)}
				flair={player.flair}
				nameColor={player.nameColor}
				steamId={player.steamId}
				tags={player.tags}
			>
				{player.name}
			</PlayerName>
			<PlayerBadges marks={large ? true : "icon"} steamId={player.steamId} />
		</PlayerLink>
	);
}

const RESTING: Record<Exclude<TitleCard["state"], "held">, string> = {
	pending: "Being decided right now. Check back in a few minutes.",
	resting: "Nobody reached the minimum, so it is up for grabs.",
	revoked: "Taken away by staff. It rests until it moves on.",
};

function Heading({ children }: { children: ReactNode }) {
	return (
		<h4 className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
			{children}
		</h4>
	);
}

/** Who holds it now, with the number that won it. */
function HoldsNow({ action, card }: { action?: ReactNode; card: TitleCard }) {
	const holder = card.state === "held" ? card.holder : null;
	if (!holder) {
		return (
			<div className="rounded-xl bg-tint px-3 py-2.5">
				<Heading>Holds it now</Heading>
				<p className="mt-1.5 text-[13px] text-muted-foreground">
					{RESTING[card.state === "held" ? "resting" : card.state]}
				</p>
			</div>
		);
	}
	return (
		<div className="flex items-center gap-3 rounded-xl bg-tint px-3 py-2.5 max-[19rem]:flex-wrap">
			<div className="min-w-0 flex-1 max-[19rem]:basis-full">
				<Heading>Holds it now</Heading>
				<div className="mt-1.5">
					<Player large player={holder.player} />
				</div>
				<p className="mt-1 text-[13px] text-muted-foreground">
					{holder.text}
					{card.boostPct > 0 ? `, earns ${card.boostPct}% more XP in game` : ""}
				</p>
			</div>
			{action}
		</div>
	);
}

/** Who has held it the most, and how often. Nothing before its first holder. */
function HeldMost({ card }: { card: TitleCard }) {
	const most = card.mostHeld;
	if (!most) {
		return null;
	}
	return (
		<div className="px-3">
			<Heading>Held it most</Heading>
			<div className="mt-1 flex items-center gap-2.5 text-sm">
				<span className="min-w-0 flex-1">
					<Player player={most.player} />
				</span>
				<span className="shrink-0 tabular-nums">
					{most.times === 1 ? "once" : `${most.times} times`}
				</span>
			</div>
		</div>
	);
}

const shortOf = (card: TitleCard): string =>
	card.region ? "needs 5 hours played" : "below the minimum";

/** Marks the signed-in player's own line. */
function You({ className }: { className: string }) {
	return (
		<span
			className={cn(
				"shrink-0 rounded-full bg-brand/15 px-1.5 font-semibold text-[11px] text-brand-text",
				className
			)}
		>
			You
		</span>
	);
}

/** A line of the race; `mine` marks the signed-in player's own. */
function RaceLine({
	children,
	mine = false,
	note,
	place,
	text,
}: {
	children: ReactNode;
	mine?: boolean;
	/** The small line under the number. */
	note?: string | null;
	place?: number;
	text?: string;
}) {
	return (
		<li
			className={cn(
				"@container flex items-center gap-2.5 px-3 py-1 text-sm",
				mine && "rounded-lg bg-brand/10 py-1.5"
			)}
		>
			{place === undefined ? null : (
				<span className="min-w-4 shrink-0 text-center font-display font-extrabold text-muted-foreground tabular-nums">
					{place}
				</span>
			)}
			<span className="min-w-0 flex-1">
				<span className="flex items-center gap-2.5">
					<span className="min-w-0 flex-1">{children}</span>
					{mine ? <You className="@max-[18.5rem]:hidden" /> : null}
					{text ? (
						<span className="shrink-0 text-right tabular-nums">{text}</span>
					) : null}
				</span>
				{/* Under both, so that neither cuts the name on a narrow card. */}
				<span className="flex items-center gap-2.5">
					{mine ? <You className="@[18.5rem]:hidden" /> : null}
					{text && note ? (
						<span className="ml-auto text-[11px] text-muted-foreground">
							{note}
						</span>
					) : null}
				</span>
			</span>
		</li>
	);
}

/**
 * The running race: the three in front, and the signed-in player with their
 * face and name, marked among the three or on a line of their own. With
 * nothing counted yet, their line says what puts them on the board.
 */
function Race({
	card,
	viewer,
}: {
	card: TitleCard;
	viewer: TitlePlayer | null;
}) {
	const { me } = card;
	const isMine = (row: TitleRaceRow) =>
		me !== null && me.place !== null && row.place === me.place;
	const ownLine = me && !card.race.some(isMine);
	return (
		<>
			{card.race.length === 0 ? (
				<p className="mt-1 px-3 text-[13px] text-muted-foreground">
					Nobody yet. The first number counted takes the lead.
				</p>
			) : null}
			<ol className="mt-1">
				{card.race.map((row) => (
					<RaceLine
						key={row.place}
						mine={isMine(row)}
						note={row.qualified ? null : shortOf(card)}
						place={row.place}
						text={row.text}
					>
						<Player
							player={isMine(row) ? (viewer ?? row.player) : row.player}
						/>
					</RaceLine>
				))}
				{ownLine ? (
					<RaceLine
						mine
						note={me.qualified ? null : shortOf(card)}
						place={me.place ?? undefined}
						text={me.place === null ? undefined : me.text}
					>
						{viewer ? <Player player={viewer} /> : null}
						{me.place === null ? (
							<span className="mt-0.5 block text-[13px] text-muted-foreground">
								{card.start}
							</span>
						) : null}
					</RaceLine>
				) : null}
			</ol>
		</>
	);
}

/**
 * The title's name in the gradient it has beside a player's name (#1343,
 * #1432: each title has its own; worn-title.tsx). The stops are light, so
 * the light theme puts it on TF2's dark chat fill. A title without a gradient
 * stays plain.
 */
function TitleName({ card }: { card: TitleCard }) {
	const gradient = catalogueTitleGradient(card.id);
	if (!gradient) {
		return card.label;
	}
	const look = titleGradientStyle(gradient);
	return (
		<span
			className="-ms-1 inline-block rounded-md px-1.5 py-1 dark:ms-0 dark:p-0"
			style={{ backgroundColor: themed(TAG_FILL_DARK, null) }}
		>
			<span
				className={cn("flair-name--spectrum flair-anim", look.className)}
				data-title-gradient={gradient.mode}
				style={look.style as CSSProperties}
			>
				{card.label}
			</span>
		</span>
	);
}

/** The title's drawing on its own colours, moving like its name. */
function Medal({ card }: { card: TitleCard }) {
	const gradient = catalogueTitleGradient(card.id);
	const look = gradient ? titleGradientStyle(gradient) : null;
	return (
		<span
			className={cn("title-fill title-medal size-14", look?.className)}
			style={look?.style as CSSProperties | undefined}
		>
			<TitleGlyph className="size-8" icon={card.icon} />
		</span>
	);
}

/**
 * One title on /titles: a medal and its name in its own colours, who holds it
 * now with the number that won it in plain words, who has held it the most,
 * and the running race with the viewer's own place, down to when it changes
 * hands.
 */
export function TitlePlaque({
	action,
	card,
	movesAt,
	nextLabel,
	viewer,
}: {
	/** Staff: the control that takes the title away. */
	action?: ReactNode;
	card: TitleCard;
	/** ISO time it goes to its next holder. */
	movesAt: string;
	/** "tomorrow" for daily titles, "next week" for region owners. */
	nextLabel: string;
	/** The signed-in player, for their own line in the race. */
	viewer: TitlePlayer | null;
}) {
	return (
		<article
			aria-label={card.label}
			className={cn(
				"flex scroll-mt-24 flex-col gap-3 rounded-2xl bg-card p-4",
				titleToneClass(card.tone)
			)}
			// The home page's title holders link here (/titles#<id>).
			id={card.id}
		>
			<header className="flex items-center gap-3 max-[19rem]:flex-wrap">
				<Medal card={card} />
				<div className="min-w-0">
					<h3 className="text-balance font-display font-extrabold text-[22px] uppercase leading-[0.95]">
						<TitleName card={card} />
					</h3>
					<p className="mt-1 text-[13px] text-muted-foreground leading-snug">
						{card.how}
					</p>
				</div>
			</header>
			<HoldsNow action={action} card={card} />
			<HeldMost card={card} />
			<div className="flex-1">
				<div className="px-3">
					<Heading>Leading now for {nextLabel}</Heading>
				</div>
				<Race card={card} viewer={viewer} />
			</div>
			<p className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 px-3 text-[12px] text-muted-foreground tabular-nums">
				<span>Minimum to win: {card.minimumText}</span>
				<span>
					<ChangesHands at={movesAt} />
				</span>
			</p>
		</article>
	);
}
