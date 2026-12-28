"use client";

// Where a thread's Insights card goes (#1213): for its author and staff
// (mods and up, as the API checks); nothing for anyone else. The card and its
// chart load for them alone. It is in the page's first HTML, and who sees it is
// known there: a card that comes later pushes the rest of the thread down on a
// phone (#1424).
import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";
import type { ThreadDetail } from "./types";

// No `loading`: it would take the card out of the first HTML until its code is
// there, and the thread below would jump up and down (#2331).
const ThreadInsightsCard = dynamic(() =>
	optionalPart(
		import("./thread-insights-card").then((m) => m.ThreadInsightsCard)
	)
);

export function ThreadInsightsSlot({
	detail,
	className,
}: {
	detail: ThreadDetail;
	className?: string;
}) {
	const { thread, viewer } = detail;
	// canDelete: the author or a mod, on a live thread.
	if (!viewer.canDelete) {
		return null;
	}
	return (
		<ThreadInsightsCard
			className={className}
			own={viewer.isAuthor}
			threadId={thread.id}
		/>
	);
}
