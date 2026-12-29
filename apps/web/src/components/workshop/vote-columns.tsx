import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/**
 * The parts of a vote page in the order to read them: the question, the ballot
 * with its results, the comments. A wide vote has two columns on a desktop: the
 * ballot stands beside the question and the comments.
 */
export function VoteColumns({
	ballot,
	details,
	discussion,
	wide,
}: {
	ballot: ReactNode;
	details: ReactNode;
	discussion: ReactNode;
	wide: boolean;
}) {
	return (
		<div
			className={
				wide
					? "grid grid-cols-1 items-start gap-x-8 gap-y-6 lg:grid-cols-2 lg:grid-rows-[auto_1fr]"
					: "max-w-3xl space-y-6"
			}
		>
			<div className="min-w-0">{details}</div>
			<div
				className={cn(
					"min-w-0 space-y-6",
					wide && "lg:col-start-2 lg:row-span-2 lg:row-start-1"
				)}
			>
				{ballot}
			</div>
			<div className="min-w-0">{discussion}</div>
		</div>
	);
}
