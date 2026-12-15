import { placesMoved } from "@hype/contracts/guilds-rules";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon, MinusIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { GuildBanner } from "./banner/guild-banner";
import type { GuildFlag, HqPlayer, Medal } from "./types";
import { MEDAL_NAMES } from "./words";

/** `--guild` for everything inside: bars and marks take the flag's colour. */
export const guildVars = (color: string): CSSProperties =>
	({ "--guild": color }) as CSSProperties;

/** A calm panel with a display-face title and room for one thing on the right. */
export function Panel({
	aside,
	children,
	className,
	id,
	title,
}: {
	aside?: ReactNode;
	children: ReactNode;
	className?: string;
	id?: string;
	title: string;
}) {
	return (
		<section
			aria-labelledby={id ? `${id}-title` : undefined}
			className={cn("rounded-2xl bg-card p-4 sm:p-5", className)}
			id={id}
		>
			<div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<h2
					className="font-display font-extrabold text-xl uppercase leading-none"
					id={id ? `${id}-title` : undefined}
				>
					{title}
				</h2>
				{aside ? (
					<div className="text-muted-foreground text-xs">{aside}</div>
				) : null}
			</div>
			{children}
		</section>
	);
}

export function PlayerFace({
	className,
	player,
}: {
	className?: string;
	player: HqPlayer;
}) {
	return (
		<Avatar className={cn("size-6", className)}>
			<AvatarImage alt="" src={player.avatar} />
			<ClassAvatarFallback seed={player.name} />
		</Avatar>
	);
}

/** The guild tag as a small plate: "SAP". */
export function TagPlate({
	className,
	tag,
}: {
	className?: string;
	tag: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-5 shrink-0 items-center rounded bg-tint-strong px-1.5 font-semibold text-[11px] text-muted-foreground uppercase leading-none tracking-wide",
				className
			)}
		>
			{tag}
		</span>
	);
}

/** Pennant, tag and name: how a guild is written in any list. */
export function GuildName({
	className,
	flag,
}: {
	className?: string;
	flag: GuildFlag;
}) {
	return (
		<span className={cn("flex min-w-0 items-center gap-2", className)}>
			<GuildBanner flag={flag} size="sm" />
			<TagPlate tag={flag.tag} />
			<span className="truncate font-medium">{flag.name}</span>
		</span>
	);
}

const METAL: Record<Medal, { face: string; rim: string }> = {
	bronze: { face: "#cd7f45", rim: "#8a4a1c" },
	gold: { face: "#f2c14e", rim: "#a67912" },
	silver: { face: "#c9d0db", rim: "#77818f" },
};

export const metalOf = (medal: Medal) => METAL[medal];

/**
 * A medal as a drawn disc on a ribbon. `reached` false draws the outline
 * only, so the bar's marks read as "still to earn" without relying on colour.
 */
export function MedalDisc({
	className,
	medal,
	reached = true,
	ribbon = false,
}: {
	className?: string;
	medal: Medal;
	reached?: boolean;
	ribbon?: boolean;
}) {
	const { face, rim } = METAL[medal];
	return (
		<svg
			aria-hidden="true"
			className={cn("size-5 shrink-0", className)}
			focusable="false"
			viewBox={ribbon ? "0 0 24 34" : "0 0 24 24"}
		>
			{ribbon ? (
				<path
					d="M6 0H18L15.5 14H8.5Z"
					fill="var(--guild, currentColor)"
					opacity={reached ? 1 : 0.35}
				/>
			) : null}
			<g transform={ribbon ? "translate(0 10)" : undefined}>
				<circle
					cx="12"
					cy="12"
					fill={reached ? face : "none"}
					opacity={reached ? 1 : 0.7}
					r="10"
					stroke={reached ? rim : "currentColor"}
					strokeDasharray={reached ? undefined : "2.5 2.5"}
					strokeWidth="2"
				/>
				{reached ? (
					<>
						<circle
							cx="12"
							cy="12"
							fill="none"
							opacity="0.55"
							r="6.6"
							stroke={rim}
							strokeWidth="1.2"
						/>
						<path
							d="M8.6 12.2L11 14.6L15.6 9.8"
							fill="none"
							stroke={rim}
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeWidth="2"
						/>
					</>
				) : null}
			</g>
		</svg>
	);
}

/** A medal with its name, for lists and logs. */
export function MedalLabel({ medal }: { medal: Medal }) {
	return (
		<span className="inline-flex items-center gap-1 font-semibold">
			<MedalDisc className="size-4" medal={medal} />
			{MEDAL_NAMES[medal]}
		</span>
	);
}

/** Places moved since yesterday: an arrow, a number, and words for readers. */
export function Moved({
	position,
	since = "yesterday",
	yesterday,
}: {
	position: number;
	/** What `yesterday` is measured from, in words. */
	since?: string;
	yesterday: number | null;
}) {
	if (yesterday === null) {
		return (
			<span className="rounded bg-tint-strong px-1 font-semibold text-[10px] uppercase tracking-wide">
				New
			</span>
		);
	}
	const moved = placesMoved(position, yesterday);
	if (moved === 0) {
		return (
			<span className="inline-flex items-center text-muted-foreground">
				<MinusIcon aria-hidden="true" className="size-3.5" />
				<span className="sr-only">Same place as {since}</span>
			</span>
		);
	}
	const up = moved > 0;
	return (
		<span
			className={cn(
				"inline-flex items-center gap-0.5 font-semibold text-xs tabular-nums",
				up ? "text-success" : "text-destructive"
			)}
		>
			{up ? (
				<ArrowUpIcon aria-hidden="true" className="size-3.5" />
			) : (
				<ArrowDownIcon aria-hidden="true" className="size-3.5" />
			)}
			{Math.abs(moved)}
			<span className="sr-only">
				{up ? ` up since ${since}` : ` down since ${since}`}
			</span>
		</span>
	);
}
