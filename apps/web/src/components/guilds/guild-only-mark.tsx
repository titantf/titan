import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";

/** On what only the members of a guild find: a post, a giveaway. */
export function GuildOnlyMark({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold text-muted-foreground text-xs",
				className
			)}
		>
			<LockIcon aria-hidden="true" className="size-3.5" /> Guild only
		</span>
	);
}
