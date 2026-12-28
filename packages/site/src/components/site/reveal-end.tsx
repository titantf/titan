"use client";

import { Button } from "@hype/ui/components/button";
import { goToNew } from "@hype/ui/lib/focus-near";
import { useCallback, useRef, useState } from "react";

import { BackToTop } from "@/components/site/back-to-top";
import { useNearEnd } from "@/components/updates/use-near-end";
import { formatNumber } from "@/lib/format";

/**
 * Endless reveal (#873) for a list that is already fully in memory: show the
 * first chunk, reveal the next as the end nears the screen. There is no
 * fetching, so no skeleton rows, and no scrolling of our own (nothing to
 * animate, so reduced motion is respected).
 */

export interface Reveal {
	chunk: number;
	hasMore: boolean;
	/** Reveals the next chunk. */
	more: () => void;
	/** Rows to render now (the first `shown` of the list). */
	shown: number;
	total: number;
}

/**
 * How many of `total` rows are revealed. Pass a `resetKey` (the filter and
 * sort) so a change starts again from the first chunk.
 */
export function useReveal(total: number, chunk: number, resetKey = ""): Reveal {
	const [state, setState] = useState({ count: chunk, key: resetKey });
	// A new filter/sort starts over; derived during render, no extra pass.
	const count = state.key === resetKey ? state.count : chunk;
	const more = useCallback(() => {
		setState({ count: Math.min(count + chunk, total), key: resetKey });
	}, [chunk, count, resetKey, total]);
	return {
		chunk,
		hasMore: count < total,
		more,
		shown: Math.min(count, total),
		total,
	};
}

/** Goes right under the list: auto-reveal, a real button, the end line. */
export function RevealEnd({
	reveal,
	noun = "items",
}: {
	reveal: Reveal;
	/** "Show more {noun}", "That's all N {noun}." */
	noun?: string;
}) {
	const end = useRef<HTMLDivElement>(null);
	// `more` changes with every reveal, so the observer re-checks and keeps
	// revealing while the end is still near the screen.
	useNearEnd(end, reveal.hasMore, reveal.more);
	// A list that fits in the first chunk has nothing to say.
	if (reveal.total <= reveal.chunk) {
		return null;
	}
	return (
		<div className="space-y-3" ref={end}>
			{reveal.hasMore ? (
				<div className="flex justify-center">
					<Button
						onClick={reveal.more}
						onFocus={goToNew}
						size="sm"
						variant="outline"
					>
						Show more {noun}
					</Button>
				</div>
			) : (
				<p className="py-2 text-center text-muted-foreground text-xs">
					{`That's all ${formatNumber(reveal.total)} ${noun}.`}
				</p>
			)}
			<BackToTop />
		</div>
	);
}
