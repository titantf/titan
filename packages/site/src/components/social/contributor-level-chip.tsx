import {
	type ContributorLevel,
	contributorLevelLabel,
} from "@hype/contracts/contributor-levels";
import { CONTRIBUTOR_NAME } from "@hype/contracts/linked-accounts";
import { cn } from "@hype/ui/lib/utils";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { LevelNum } from "@/components/core/num";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";

/** The contributor level a profile payload carries, if any (#676). */
export function contributorLevelOf(
	view: object | null | undefined
): ContributorLevel | null {
	const contributor = (
		view as { contributor?: { level?: ContributorLevel | null } | null } | null
	)?.contributor;
	const level = contributor?.level;
	return level && typeof level.level === "number" && level.name ? level : null;
}

/**
 * A player's contributor level from their GitHub work on titantf (#676):
 * merged pull requests and completed issues. A chip in the profile's levels
 * row next to the admin level, laid out like it: the level's own badge
 * (#1240, staff-level-badge.tsx), "Contributor", the level's name (left out at level 1,
 * which is called Contributor too), then "Lv" and the level. The tooltip
 * counts the work. Renders nothing without a level.
 */
export function ContributorLevelChip({
	className,
	level,
	who,
}: {
	className?: string;
	level: ContributorLevel | null | undefined;
	/** Whose level: "You", or the player's name. With it, a press opens the
	 * badge window (#1430) on every level; without it the chip is plain. */
	who?: string | null;
}) {
	if (!level) {
		return null;
	}
	const label = contributorLevelLabel(level);
	const chip = (
		<span
			className={cn(
				"inline-flex min-h-6 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl bg-muted py-1 pr-2.5 pl-1.5 text-xs leading-4",
				className
			)}
			title={label}
		>
			<StaffLevelBadge
				decorative
				kind="contributor"
				level={level.level}
				size={20}
			/>
			<span
				aria-hidden="true"
				className="whitespace-nowrap text-muted-foreground"
			>
				{CONTRIBUTOR_NAME}
			</span>
			{level.name === CONTRIBUTOR_NAME ? null : (
				<span
					aria-hidden="true"
					className="whitespace-nowrap font-medium text-foreground"
				>
					{level.name}
				</span>
			)}
			<span
				aria-hidden="true"
				className="whitespace-nowrap text-foreground tabular-nums"
			>
				<span className="text-muted-foreground">Lv </span>
				<span className="font-semibold">
					<LevelNum value={level.level} />
				</span>
			</span>
			<span className="sr-only">{label}</span>
		</span>
	);
	return who ? (
		<BadgeTrigger
			className="inline-flex max-w-full rounded-xl"
			request={{ source: { kind: "contributor", level }, who }}
		>
			{chip}
		</BadgeTrigger>
	) : (
		chip
	);
}
