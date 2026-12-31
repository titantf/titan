import { shownCopyName } from "@hype/contracts/shiny";
import { Button } from "@hype/ui/components/button";

import { ColouredText } from "@/components/name-tags/coloured-text";

import type { LostPick } from "./lost-picks";

/** Names the picks that cannot go any more, and takes them out on request. */
export function LostPicksNote({
	into = "gift",
	lost,
	onTakeOut,
}: {
	/** What the picks are for, as the note calls it. */
	into?: "gift" | "offer";
	lost: readonly LostPick[];
	/** Gets the ids of all of them. */
	onTakeOut: (ids: string[]) => void;
}) {
	if (lost.length === 0) {
		return null;
	}
	return (
		<div
			className="flex flex-wrap items-center gap-3 rounded-2xl bg-tint p-3 text-sm"
			role="status"
		>
			<div className="min-w-0 flex-1 basis-56">
				<p className="font-semibold">
					{lost.length === 1
						? `This item cannot go into the ${into} now:`
						: `These items cannot go into the ${into} now:`}
				</p>
				<ul className="mt-1 space-y-0.5">
					{lost.map(({ item, reason }) => (
						<li className="break-words" key={item.id}>
							<ColouredText text={shownCopyName(item)} />:{" "}
							<span className="text-muted-foreground">{reason}</span>
						</li>
					))}
				</ul>
			</div>
			<Button
				onClick={() => onTakeOut(lost.map(({ item }) => item.id))}
				type="button"
				variant="outline"
			>
				{lost.length === 1 ? "Take it out" : "Take them out"}
			</Button>
		</div>
	);
}
