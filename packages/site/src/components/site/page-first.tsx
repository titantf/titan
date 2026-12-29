"use client";

import { type ComponentType, type ReactNode, Suspense, useState } from "react";

import { useHydrated } from "@/hooks/use-hydrated";

/**
 * A part whose code comes in a file of its own (`next/dynamic` without
 * `loading`), and that the page does not wait for. After a tap on a link such
 * a part has no boundary, so React kept the old page on the screen until its
 * code was there: a profile came 2.4 s late on a slow phone, for cards far down
 * the page (titan#4584). Here the page shows first, with `place` where the part
 * will be.
 *
 *   export const Shelf = pageFirst(
 *   	dynamic(() => optionalPart(import("./shelf").then((m) => m.Shelf))),
 *   	<Skeleton className="h-40" />
 *   );
 *
 * The first page of a visit has the part in its HTML and gets no boundary:
 * React would send a large one after the rest of the page and show it a moment
 * later (#1459).
 */
export function pageFirst<P extends object>(
	Part: ComponentType<P>,
	place: ReactNode = null
): ComponentType<P> {
	return function PageFirst(props: P) {
		// As it was when the part came: a boundary added later would draw it anew.
		const [opened] = useState(useHydrated());
		const part = <Part {...props} />;
		return opened ? <Suspense fallback={place}>{part}</Suspense> : part;
	};
}
