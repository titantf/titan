"use client";

import { type ComponentType, lazy, type ReactNode, Suspense } from "react";

import { useHydrated } from "@/hooks/use-hydrated";
import type {
	NewBadgeProps,
	NewInMenuProps,
	NewTrailProps,
} from "./new-badge-drawn";

/**
 * A part of the "New" badges, which loads after the page: the dates of every
 * page and setting are too much for the first load of each page, and no badge
 * shows before the page runs in the browser. When it cannot load, the page
 * stays as it is, without badges.
 */
const late = <P extends object>(part: () => Promise<ComponentType<P>>) =>
	lazy<ComponentType<P>>(() =>
		part().then(
			(shown) => ({ default: shown }),
			() => ({ default: () => null })
		)
	);

const Drawn = late<NewBadgeProps>(() =>
	import("./new-badge-drawn").then((m) => m.NewBadge)
);
const DrawnTrail = late<NewTrailProps>(() =>
	import("./new-badge-drawn").then((m) => m.NewTrail)
);
const DrawnInMenu = late<NewInMenuProps>(() =>
	import("./new-badge-drawn").then((m) => m.NewInMenu)
);
const Sync = late<object>(() =>
	import("./seen-badges-sync").then((m) => m.SeenBadgesSync)
);

function Late({ children }: { children: ReactNode }) {
	return useHydrated() ? <Suspense fallback={null}>{children}</Suspense> : null;
}

/** The "New" badge of a page, a tab or a setting (new-badge-drawn.tsx). */
export const NewBadge = (props: NewBadgeProps) => (
	<Late>
		<Drawn {...props} />
	</Late>
);

/** What is new at the end of a menu row (new-badge-drawn.tsx). */
export const NewTrail = (props: NewTrailProps) => (
	<Late>
		<DrawnTrail {...props} />
	</Late>
);

/** The dot of the phone's menu button (new-badge-drawn.tsx). */
export const NewInMenu = (props: NewInMenuProps) => (
	<Late>
		<DrawnInMenu {...props} />
	</Late>
);

/** Keeps what this viewer has seen (seen-badges-sync.tsx). */
export const SeenBadges = () => (
	<Late>
		<Sync />
	</Late>
);
