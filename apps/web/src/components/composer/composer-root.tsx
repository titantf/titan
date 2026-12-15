"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	lazy,
	type ReactNode,
	Suspense,
	useMemo,
	useReducer,
	useState,
} from "react";

import { BAR_POSITION, BAR_SURFACE, ComposerContext } from "./composer-context";
import { composerReducer, initialComposer } from "./composer-state";

// The bar is its own chunk, out of the page's first-load JS. Until it is
// there, an empty bar of the same size holds its place, so nothing moves.
const FloatingComposer = lazy(() =>
	import("./floating-composer").then((m) => ({ default: m.FloatingComposer }))
);

function BarPlaceholder({ className }: { className?: string }) {
	return (
		<div aria-hidden="true" className={cn(BAR_POSITION, className)}>
			<div className={BAR_SURFACE}>
				<div className="mb-0.5 h-10" />
			</div>
		</div>
	);
}

/**
 * The floating composer of a post or forum thread page: wrap the page's
 * content in it, inside its `PageContainer`. The bar is the container's last
 * child and sticks to the bottom of the screen (above the phone bar and the
 * keyboard) while the page scrolls; it takes its own room at the end, so it
 * never covers the last reply. The comment list draws its reply box into
 * the bar with `ComposerReply` (composer-context.tsx). `replyable`: the page
 * takes replies (a signed-out viewer gets the sign-in there instead);
 * without it the bar only searches.
 */
export function ComposerRoot({
	children,
	className,
	replyable,
}: {
	children: ReactNode;
	/** The bar's width on desktop (the content column, beside an aside). */
	className?: string;
	replyable: boolean;
}) {
	const [state, dispatch] = useReducer(
		composerReducer,
		replyable,
		initialComposer
	);
	const [replySlot, setReplySlot] = useState<HTMLElement | null>(null);
	const value = useMemo(
		() => ({ dispatch, replySlot, setReplySlot, state }),
		[replySlot, state]
	);
	return (
		<ComposerContext.Provider value={value}>
			{children}
			<Suspense fallback={<BarPlaceholder className={className} />}>
				<FloatingComposer className={className} />
			</Suspense>
		</ComposerContext.Provider>
	);
}
