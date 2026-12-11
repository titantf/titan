import type { FactionTagRef } from "@hype/contracts/factions";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

const CHIP =
	"inline-flex shrink-0 items-center gap-1 rounded border px-1 font-medium font-mono text-[10px] text-muted-foreground uppercase leading-4 tracking-wide";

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
 * The faction tag shown next to a player's name. The colour is a dot only
 * (text stays muted, so every palette colour keeps its contrast). It links
 * to the faction page only when `link` is true: pass the factions switch
 * (`getFeatureSwitches()`, lib/feature-switches.ts), since that page is a 404
 * while the API holds factions off, and false inside another link (leaderboard
 * rows), where links cannot nest.
 */
export function FactionTag({
	className,
	faction,
	link,
}: {
	className?: string;
	faction: FactionTagRef | null | undefined;
	link: boolean;
}) {
	if (!faction) {
		return null;
	}
	const label = `Guild ${faction.name}`;
	if (!link) {
		return (
			<span className={cn(CHIP, className)} title={label}>
				<Dot color={faction.color} />
				{faction.tag}
			</span>
		);
	}
	return (
		<Link
			aria-label={label}
			className={cn(
				CHIP,
				"hover:border-foreground/40 hover:text-foreground focus-visible:outline-ring focus-visible:outline-2",
				className
			)}
			href={`/factions/${encodeURIComponent(faction.tag)}` as Route}
			prefetch={false}
			title={label}
		>
			<Dot color={faction.color} />
			{faction.tag}
		</Link>
	);
}
