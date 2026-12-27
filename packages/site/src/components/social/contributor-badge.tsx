import {
	CONTRIBUTOR_NAME,
	type ContributorRepo,
	contributorTooltip,
} from "@hype/contracts/linked-accounts";
import { cn } from "@hype/ui/lib/utils";

import { RoleMark } from "./role-mark";

/**
 * The Contributor mark: a player whose linked GitHub account has commits in
 * a public titantf repository (synced from GitHub every 6 hours). Next to the
 * name it is the symbol alone, like the staff and Titan+ marks (#766); the
 * tooltip names the repositories. `label` adds the word beside the symbol,
 * for places that explain the mark (Settings > Connections). Renders nothing
 * for anyone else.
 */
export function ContributorBadge({
	className,
	contributor,
	label = false,
}: {
	className?: string;
	contributor: { repos: ContributorRepo[] } | null | undefined;
	label?: boolean;
}) {
	if (!contributor || contributor.repos.length === 0) {
		return null;
	}
	const mark = (
		<RoleMark
			className={label ? undefined : className}
			kind="contributor"
			tip={contributorTooltip(contributor.repos)}
		/>
	);
	if (!label) {
		return mark;
	}
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1 font-medium text-xs",
				className
			)}
		>
			{mark}
			{/* The mark is named with the same word. */}
			<span aria-hidden="true">{CONTRIBUTOR_NAME}</span>
		</span>
	);
}
