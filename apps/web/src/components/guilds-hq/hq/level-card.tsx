import type { Unlock } from "@hype/contracts/guilds-rules";
import { guildLevel, UNLOCKS } from "@hype/contracts/guilds-rules";
import { LibraryIcon } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { GuildBanner } from "../banner/guild-banner";
import { Panel, TagPlate } from "../parts";
import type { GuildFlag } from "../types";

/** What an unlock looks like on this guild: its own banner, tag or shelf. */
export function UnlockArt({
	flag,
	unlock,
}: {
	flag: GuildFlag;
	unlock: Unlock;
}) {
	if (unlock.kind === "pattern" || unlock.kind === "trim") {
		return (
			<GuildBanner
				className="w-7"
				flag={{
					...flag,
					pattern: unlock.pattern ?? flag.pattern,
					trim: unlock.kind === "trim" ? "gold" : flag.trim,
				}}
				size="sm"
			/>
		);
	}
	if (unlock.kind === "tag") {
		return (
			<TagPlate
				className={
					unlock.tagStyle === "solid"
						? "bg-foreground text-background border-transparent"
						: "text-foreground border-2 border-(--guild)"
				}
				tag={flag.tag}
			/>
		);
	}
	return (
		<span className="bg-tint-strong flex h-9 w-7 items-center justify-center rounded-md">
			<LibraryIcon aria-hidden="true" className="size-4" />
		</span>
	);
}

/**
 * The guild's level: XP fills it, and each level's reward is a look for the
 * banner, the tag or the shelf. Never power, credits or items.
 */
export function LevelCard({
	className,
	flag,
	xp,
}: {
	className?: string;
	flag: GuildFlag;
	xp: number;
}) {
	const { into, level, need } = guildLevel(xp);
	const upcoming = UNLOCKS.filter((u) => u.level > level).slice(0, 3);
	const [next, ...later] = upcoming;
	return (
		<Panel
			aside="Unlocks looks only"
			className={className}
			id="level"
			title="Guild level"
		>
			<div className="flex items-center gap-4">
				<span className="font-display text-6xl leading-[0.8] font-extrabold tabular-nums">
					{level}
				</span>
				<div className="min-w-0 flex-1">
					<div
						aria-label={`Level ${level}: ${formatNumber(into)} of ${formatNumber(need)} guild XP`}
						aria-valuemax={need}
						aria-valuemin={0}
						aria-valuenow={into}
						className="bg-tint-strong h-3 overflow-hidden rounded-[4px]"
						role="progressbar"
					>
						<div
							className="h-full rounded-[4px] bg-(--guild) transition-[width] duration-500 motion-reduce:transition-none"
							style={{ width: `${need > 0 ? (into / need) * 100 : 100}%` }}
						/>
					</div>
					<p className="text-muted-foreground mt-1.5 text-xs tabular-nums">
						<span className="text-foreground font-semibold">
							{formatNumber(into)}
						</span>{" "}
						/ {formatNumber(need)} guild XP
					</p>
				</div>
			</div>
			{next ? (
				<div className="bg-tint mt-4 flex items-center gap-3 rounded-xl p-3">
					<UnlockArt flag={flag} unlock={next} />
					<div className="min-w-0">
						<p className="text-muted-foreground text-xs">
							Next, at level {next.level}
						</p>
						<p className="text-sm font-semibold">{next.label}</p>
					</div>
				</div>
			) : null}
			{later.length > 0 ? (
				<ul className="mt-3 space-y-1.5 text-xs">
					{later.map((u) => (
						<li
							className="text-muted-foreground flex items-center gap-2"
							key={u.level}
						>
							<span className="w-14 font-semibold tabular-nums">
								Level {u.level}
							</span>
							{u.label}
						</li>
					))}
				</ul>
			) : null}
		</Panel>
	);
}
