import { ArrowLeftRightIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The two sides of an offer, one under the other on phones. Next to each other
 * both start at the top and are as tall as the longer one, so a side with few
 * items never hangs halfway down beside a long one.
 */
export function OfferSides({
	mine,
	theirs,
}: {
	mine: ReactNode;
	theirs: ReactNode;
}) {
	return (
		<div className="flex flex-col items-stretch gap-3 md:flex-row">
			{mine}
			<ArrowLeftRightIcon className="size-5 shrink-0 self-center text-muted-foreground" />
			{theirs}
		</div>
	);
}
