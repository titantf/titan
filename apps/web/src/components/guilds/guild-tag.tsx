import type { GuildTagRef } from "@hype/contracts/guilds";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

const CHIP =
	"inline-flex shrink-0 items-center gap-1 rounded bg-tint-strong px-1 font-semibold text-[10px] text-muted-foreground uppercase leading-4 tracking-wide";

function Dot({ color }: { color: string }) {
	return (
		<span
			aria-hidden
			className="size-1.5 rounded-full"
			style={{ backgroundColor: color }}
		/>
	);
}

/**
 * The guild tag shown next to a player's name. The colour is a dot only
 * (text stays muted, so every palette colour keeps its contrast). It links
 * to the guild page only when `link` is true: pass the guilds switch
 * (`getFeatureSwitches()`, lib/feature-switches.ts), since that page is a 404
 * while the API holds guilds off, and false inside another link (leaderboard
 * rows), where links cannot nest.
 */
export function GuildTag({
	className,
	guild,
	link,
}: {
	className?: string;
	guild: GuildTagRef | null | undefined;
	link: boolean;
}) {
	if (!guild) {
		return null;
	}
	const label = `Guild ${guild.name}`;
	if (!link) {
		return (
			<span className={cn(CHIP, className)} title={label}>
				<Dot color={guild.color} />
				{guild.tag}
			</span>
		);
	}
	return (
		<Link
			aria-label={label}
			className={cn(
				CHIP,
				"hover:text-foreground focus-visible:outline-ring focus-visible:outline-2",
				className
			)}
			href={`/guilds/${encodeURIComponent(guild.tag)}` as Route}
			prefetch={false}
			title={label}
		>
			<Dot color={guild.color} />
			{guild.tag}
		</Link>
	);
}
