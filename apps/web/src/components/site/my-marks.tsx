import { highestRole } from "@hype/auth/role-rank";
import { roleMarksFor } from "@hype/contracts/role-marks";
import { cn } from "@hype/ui/lib/utils";

import { ContributorBadge } from "@/components/social/contributor-badge";
import { RoleMark } from "@/components/social/role-mark";
import { roleOf } from "@/lib/staff-role";
import type { Me } from "@/lib/types";

/**
 * Titan+ of your own. `me.plus` is also true for staff without it, and staff
 * wear the heart only when they have Titan+ as well.
 */
const hasOwnPlus = (me: Me): boolean =>
	Date.parse(me.profile?.plusUntil ?? "") > Date.now();

/**
 * Every symbol you have beside your name (#1502, #766), in the profile
 * header's order: staff star, Titan+ heart, Contributor diamond.
 */
export function MyMarks({ className, me }: { className?: string; me: Me }) {
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1 empty:hidden",
				className
			)}
		>
			{roleMarksFor(highestRole(roleOf(me)), hasOwnPlus(me)).map((kind) => (
				<RoleMark key={kind} kind={kind} />
			))}
			<ContributorBadge contributor={me.contributor} />
		</span>
	);
}
