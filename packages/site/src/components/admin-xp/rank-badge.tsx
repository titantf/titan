import { ADMIN_RANKS, type AdminBadge } from "@hype/contracts/admin-xp";
import { cn } from "@hype/ui/lib/utils";
import { LevelNum } from "@/components/core/num";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { formatNumberFull } from "@/lib/format";

/**
 * The rank's badge (#1240, Designer 2's art in staff-level-badge.tsx), in
 * the rank's colour like the rank title. The rank's name is in the theme's
 * own text colour.
 */
function RankArt({ badge, size }: { badge: AdminBadge; size: number }) {
	return (
		<StaffLevelBadge
			decorative
			kind="admin"
			level={badge.level}
			rank={badge.rank}
			showNumber={false}
			size={size}
		/>
	);
}

/**
 * "Warden, team level 7" (staff see the level) or "Warden team rank", and
 * the XP total when the payload has it (the public profile, #1203).
 */
export function adminBadgeLabel(badge: AdminBadge): string {
	const label =
		badge.level === undefined
			? `${badge.rankName} team rank`
			: `${badge.rankName}, team level ${badge.level}`;
	return badge.xp === undefined
		? label
		: `${label}, ${formatNumberFull(badge.xp)} team XP`;
}

/**
 * The admin level as a chip in the profile's levels row (#1203), laid out
 * like the career chip: symbol, "Team", the rank's name, then "Lv" and the
 * level.
 */
function AdminLevelChip({
	badge,
	className,
}: {
	badge: AdminBadge & { level: number };
	className?: string;
}) {
	const label = adminBadgeLabel(badge);
	return (
		<span
			className={cn(
				"inline-flex min-h-6 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl bg-muted py-1 pr-2.5 pl-1.5 text-xs leading-4",
				className
			)}
			title={label}
		>
			<RankArt badge={badge} size={20} />
			<span
				aria-hidden="true"
				className="whitespace-nowrap text-muted-foreground"
			>
				Team
			</span>
			<span
				aria-hidden="true"
				className="whitespace-nowrap font-medium text-foreground"
			>
				{badge.rankName}
			</span>
			<span
				aria-hidden="true"
				className="whitespace-nowrap text-foreground tabular-nums"
			>
				<span className="text-muted-foreground">Lv </span>
				<span className="font-semibold">
					<LevelNum value={badge.level} />
				</span>
			</span>
			<span className="sr-only">{label}</span>
		</span>
	);
}

/** The admin badge a payload carries, if any (profiles, the team list). */
export function adminBadgeOf(data: object): AdminBadge | null {
	const badge = (data as { adminBadge?: AdminBadge | null }).adminBadge;
	return badge?.rank && ADMIN_RANKS.includes(badge.rank) ? badge : null;
}

/**
 * A staff member's admin rank from admin XP (#1164): the rank's symbol and
 * name, and the level number only when the payload has it (staff viewers).
 * Renders nothing without a badge (players, or staff without admin XP).
 */
export function AdminRankBadge({
	badge,
	className,
	variant = "pill",
}: {
	badge: AdminBadge | null | undefined;
	className?: string;
	/** "level": the chip for a row of levels (needs the level number). */
	variant?: "level" | "pill";
}) {
	if (!badge) {
		return null;
	}
	if (variant === "level" && badge.level !== undefined) {
		return (
			<AdminLevelChip
				badge={{ ...badge, level: badge.level }}
				className={className}
			/>
		);
	}
	const label = adminBadgeLabel(badge);
	return (
		<span
			className={cn(
				"inline-flex h-6 w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-tint px-2 font-medium text-foreground text-xs leading-none tracking-normal",
				className
			)}
			title={label}
		>
			<RankArt badge={badge} size={18} />
			<span aria-hidden="true">{badge.rankName}</span>
			{badge.level === undefined ? null : (
				<span aria-hidden="true" className="text-muted-foreground tabular-nums">
					Lv {badge.level}
				</span>
			)}
			<span className="sr-only">{label}</span>
		</span>
	);
}
