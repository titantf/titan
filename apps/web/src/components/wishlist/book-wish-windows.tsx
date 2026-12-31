"use client";

// The gift and trade windows of a friend's collection book (#4987), in a chunk
// of their own: with the offer builder in them they would otherwise be
// first-load JS of every collection book (bundle budget).
import { Spinner } from "@hype/ui/components/spinner";
import {
	type Dispatch,
	lazy,
	type SetStateAction,
	Suspense,
	useState,
} from "react";

import { AskedPart } from "@/components/core/asked-part";
import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { toast } from "@/lib/toast";

import type { WishPlayer } from "./wish-list";
import type { WishAct } from "./wish-windows";

const loadWindows = () =>
	import("./wish-windows").then((m) => ({ default: m.WishWindows }));

const WishWindows = lazy(loadWindows);

/** Once the book has a button for them: most presses then do not wait. */
export const preloadWishWindows = preloadChunk(loadWindows);

interface WindowsProps {
	act: WishAct | null;
	onAct: Dispatch<SetStateAction<WishAct | null>>;
	player: WishPlayer;
}

/** From the first press on: the moment after a gift outlives its window. */
function PressedWindows(props: WindowsProps) {
	const pressed = useOpenedOnce(props.act !== null);
	return pressed ? (
		// Its own boundary: without one React holds back every change of the page
		// until the file is there.
		<Suspense
			fallback={
				<output className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit items-center gap-2 rounded-full bg-popover px-4 py-2 text-popover-foreground text-sm shadow-xl md:bottom-6">
					<Spinner aria-hidden="true" />
					Opening
				</output>
			}
		>
			<WishWindows {...props} />
		</Suspense>
	) : null;
}

/** When their file does not load, the book stays and a toast says so. */
export function BookWishWindows(props: WindowsProps) {
	const [missed, setMissed] = useState(0);
	const onMissing = () => {
		props.onAct(null);
		setMissed((times) => times + 1);
		toast.error("This window did not load.", {
			description: "Reload the page and try again.",
			id: "wish-window-did-not-load",
		});
	};
	return (
		<AskedPart key={missed} onMissing={onMissing}>
			<PressedWindows {...props} />
		</AskedPart>
	);
}
