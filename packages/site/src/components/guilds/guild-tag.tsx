import type { GuildTagRef } from "@hype/contracts/guilds";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { TAP_LINE } from "@/lib/tap-area";

import { GuildEmblem } from "./emblem";
import { GuildTagPress } from "./guild-tag-press";

const CHIP =
	"inline-flex shrink-0 items-center gap-1 rounded bg-tint-strong px-1 font-semibold text-[10px] text-muted-foreground uppercase leading-4 tracking-wide";

/**
 * The guild's mark in its colour: the emblem (white on the colour, #766), or
 * a dot for a payload without the emblem.
 */
function Mark({ guild }: { guild: GuildTagRef }) {
	if (guild.emblem) {
		return (
			<GuildEmblem
				className="size-3.5 rounded-[3px] [&>svg]:size-2.5"
				color={guild.color}
				emblem={guild.emblem}
			/>
		);
	}
	return (
		<span
			aria-hidden
			className="size-1.5 rounded-full"
			style={{ backgroundColor: guild.color }}
		/>
	);
}

/**
 * The guild tag shown next to a player's name: the guild's emblem in its
 * colour, then the tag (text stays muted, so every palette colour keeps its
 * contrast). `compact` keeps only the emblem on phones, so a name row stays
 * on one line before the name is cut (#766), and "always" keeps only the
 * emblem at every width, for a tile or a narrow list. The hover text and the
 * accessible name always carry the full tag. A press opens the guild in the
 * same tab. Pass `link` false inside another link (leaderboard rows, name chips),
 * where links cannot nest: the tag is then no <a>, and still opens the guild.
 */
export function GuildTag({
	className,
	compact = false,
	guild,
	link,
}: {
	className?: string;
	compact?: boolean | "always";
	guild: GuildTagRef | null | undefined;
	link: boolean;
}) {
	if (!guild) {
		return null;
	}
	const label = `[${guild.tag}] Guild ${guild.name}`;
	const href = `/guilds/${encodeURIComponent(guild.tag)}`;
	const body = (
		<>
			<Mark guild={guild} />
			<span
				className={cn(
					compact && (compact === "always" ? "sr-only" : "max-sm:sr-only")
				)}
			>
				{guild.tag}
			</span>
		</>
	);
	if (!link) {
		return (
			<GuildTagPress className={cn(CHIP, className)} href={href} label={label}>
				{body}
			</GuildTagPress>
		);
	}
	return (
		<Link
			aria-label={label}
			className={cn(
				CHIP,
				"hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
				TAP_LINE,
				className
			)}
			href={href as Route}
			prefetch={false}
			title={label}
		>
			{body}
		</Link>
	);
}
