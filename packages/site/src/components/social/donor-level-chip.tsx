import {
	type DonorLevel,
	donorLevelDetail,
} from "@hype/contracts/donor-levels";
import { cn } from "@hype/ui/lib/utils";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { LevelNum } from "@/components/core/num";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";

/** The donor level a profile payload carries, if any (#676). */
export function donorLevelOf(
	view: object | null | undefined
): DonorLevel | null {
	const donor = (view as { donor?: DonorLevel | null } | null)?.donor;
	return donor && typeof donor.level === "number" && donor.name ? donor : null;
}

/**
 * A player's donor level from everything they gave titan (#676): Titan+ and
 * other payments plus trade bot gifts. A chip in the profile's levels row
 * next to the admin and contributor levels, laid out like them: the level's
 * badge (staff-level-badge.tsx), "Donor", the level's name, then "Lv" and
 * the level. The tooltip names the next level; the total stays private.
 * Renders nothing without a level.
 */
export function DonorLevelChip({
	className,
	level,
	who,
}: {
	className?: string;
	level: DonorLevel | null | undefined;
	/** Whose level: "You", or the player's name. With it, a press opens the
	 * badge window (#1430) on every level; without it the chip is plain. */
	who?: string | null;
}) {
	if (!level) {
		return null;
	}
	const label = donorLevelDetail(level);
	const chip = (
		<span
			className={cn(
				"inline-flex min-h-6 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl bg-muted py-1 pr-2.5 pl-1.5 text-xs leading-4",
				className
			)}
			title={label}
		>
			<StaffLevelBadge decorative kind="donor" level={level.level} size={20} />
			<span
				aria-hidden="true"
				className="whitespace-nowrap text-muted-foreground"
			>
				Donor
			</span>
			<span
				aria-hidden="true"
				className="whitespace-nowrap font-medium text-foreground"
			>
				{level.name}
			</span>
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
			request={{ source: { kind: "donor", level }, who }}
		>
			{chip}
		</BadgeTrigger>
	) : (
		chip
	);
}
