import {
	type CommunityLevel,
	isLevelRole,
	ROLE_LEVELS,
	roleLevelLabel,
	roleLevelName,
} from "@hype/contracts/role-levels";
import { cn } from "@hype/ui/lib/utils";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { LevelNum } from "@/components/core/num";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";

/** The Hero, YouTube and Twitch levels a profile payload carries (#1431). */
export function roleLevelsOf(
	view: object | null | undefined
): CommunityLevel[] {
	const levels = (view as { roleLevels?: CommunityLevel[] } | null | undefined)
		?.roleLevels;
	return Array.isArray(levels)
		? levels.filter(
				(row) =>
					isLevelRole(row?.role) && roleLevelName(row.role, row.level) !== null
			)
		: [];
}

function RoleLevelChip({
	level,
	role,
	who,
}: CommunityLevel & {
	/** Whose level: "You", or the player's name. */
	who: string;
}) {
	const label = roleLevelLabel(role, level) ?? "";
	const name = roleLevelName(role, level);
	const roleName = ROLE_LEVELS[role].label;
	return (
		<BadgeTrigger
			className="inline-flex max-w-full rounded-xl"
			request={{ source: { kind: role, level }, who }}
		>
			<span
				className={cn(
					"inline-flex min-h-6 max-w-full flex-wrap items-center gap-x-1.5",
					"gap-y-0.5 rounded-xl bg-muted py-1 pr-2.5 pl-1.5 text-xs leading-4"
				)}
				title={label}
			>
				<StaffLevelBadge decorative kind={role} level={level} size={20} />
				<span
					aria-hidden="true"
					className="whitespace-nowrap text-muted-foreground"
				>
					{roleName}
				</span>
				{name === roleName ? null : (
					<span
						aria-hidden="true"
						className="whitespace-nowrap font-medium text-foreground"
					>
						{name}
					</span>
				)}
				<span
					aria-hidden="true"
					className="whitespace-nowrap text-foreground tabular-nums"
				>
					<span className="text-muted-foreground">Lv </span>
					<span className="font-semibold">
						<LevelNum value={level} />
					</span>
				</span>
				<span className="sr-only">{label}</span>
			</span>
		</BadgeTrigger>
	);
}

/**
 * A player's Hero, YouTube and Twitch levels (#1431): a chip each in the
 * profile's levels row beside the admin, contributor and donor ones, laid out
 * like them: the level's badge, the role, the level's name (left out at Hero
 * 1, which is called Hero too), then "Lv" and the level. A press opens the
 * badge window on every level of the role.
 */
export function RoleLevelChips({
	levels,
	who,
}: {
	levels: readonly CommunityLevel[];
	/** Whose levels: "You", or the player's name. */
	who: string;
}) {
	return levels.map(({ level, role }) => (
		<RoleLevelChip key={role} level={level} role={role} who={who} />
	));
}
