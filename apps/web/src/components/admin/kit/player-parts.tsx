"use client";

import { cn } from "@hype/ui/lib/utils";
import { type ComponentProps, lazy, Suspense } from "react";

/**
 * The site's one player display for the staff pages, loaded on demand: the
 * hats, frames, name styles and fire weigh about 40 KB, too much for a staff
 * page to wait for (#2581, the page size budget). Until it is here a row shows
 * a circle and the plain name in the same room, so nothing moves.
 */
const Picture = lazy(() =>
	import("@/components/player/player-picture").then((m) => ({
		default: m.PlayerPicture,
	}))
);
const Name = lazy(() =>
	import("@/components/player/read-flair-name").then((m) => ({
		default: m.ReadFlairName,
	}))
);
const Level = lazy(() =>
	import("@/components/player/player-level").then((m) => ({
		default: m.PlayerLevel,
	}))
);

export function PlayerPicture(props: ComponentProps<typeof Picture>) {
	return (
		<Suspense
			fallback={
				<span
					aria-hidden="true"
					className={cn(
						"block shrink-0 rounded-full bg-muted",
						props.className
					)}
				/>
			}
		>
			<Picture {...props} />
		</Suspense>
	);
}

export function ReadFlairName(props: ComponentProps<typeof Name>) {
	return (
		<Suspense
			fallback={<span className={props.className}>{props.children}</span>}
		>
			<Name {...props} />
		</Suspense>
	);
}

export function PlayerLevel(props: ComponentProps<typeof Level>) {
	return (
		<Suspense
			fallback={
				<span aria-hidden="true" className="inline-block h-4 w-8 shrink-0" />
			}
		>
			<Level {...props} />
		</Suspense>
	);
}
