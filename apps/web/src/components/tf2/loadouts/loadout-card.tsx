"use client";

// A loadout of another player on the wall: the dressed merc, what he wears,
// the loadout's name, who made it, and the bookmark that keeps it. Browse
// and the viewer's saved list hang the same card.

import { LoadoutFace } from "./loadout-face";
import type { LoadoutSummary } from "./loadout-queries";
import { OwnerChip } from "./owner-chip";
import type { SaveViewer } from "./save-toggle";
import { SaveToggle } from "./save-toggle";

/** What the bookmark is to this viewer: theirs to press, or not. */
export function saveViewer(
	viewerId: string | undefined,
	ownerId: string
): SaveViewer {
	if (!viewerId) {
		return "signed-out";
	}
	return viewerId === ownerId ? "owner" : "signed-in";
}

export function LoadoutCard({
	backTo,
	row,
	saved,
	viewerId,
}: {
	/** Where Steam sign-in returns to. */
	backTo: string;
	row: LoadoutSummary;
	/** In the viewer's saved list already. */
	saved: boolean;
	/** The signed-in viewer's user id. */
	viewerId: string | undefined;
}) {
	return (
		<article className="flex h-full min-w-0 flex-col gap-2 rounded-2xl bg-card p-2">
			<LoadoutFace name={row.name} payload={row.payload} slug={row.slug} />
			<footer className="mt-auto flex min-w-0 items-center gap-2 pl-1">
				<OwnerChip owner={row.owner} />
				<SaveToggle
					backTo={backTo}
					className="ml-auto"
					count={row.saveCount}
					name={row.name}
					saved={saved}
					slug={row.slug}
					viewer={saveViewer(viewerId, row.owner.id)}
				/>
			</footer>
		</article>
	);
}
