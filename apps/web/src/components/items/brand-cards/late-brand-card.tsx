"use client";

import dynamic from "next/dynamic";
import {
	type FunctionComponent,
	type ReactNode,
	type RefObject,
	Suspense,
	useEffect,
	useRef,
	useState,
} from "react";
import { useReached } from "@/components/worn-look/use-reached";
import { optionalPart } from "@/lib/optional-part";

import type { BrandCardSpec } from "./spec";

interface DrawnCardProps {
	label: string;
	spec: BrandCardSpec;
	/** Stays when the code of the drawing does not load. */
	still: ReactNode;
}

const DrawnCard = dynamic(() =>
	optionalPart<FunctionComponent<DrawnCardProps>>(
		import("./brand-card").then((m) => m.BrandCard),
		({ still }: DrawnCardProps) => still
	)
);

/** The still as a drawn card rests in a tile (`.bc-body`, brand-cards.css). */
function RestingStill({ children }: { children: ReactNode }) {
	return (
		<span className="grid size-full place-items-center">
			<span className="block aspect-[1000/630] w-[94%] drop-shadow-[0_0.35em_0.5em_rgb(0_0_0/0.28)] [transform:perspective(900px)_rotateX(8deg)_rotateY(-16deg)_rotateZ(-5deg)]">
				{children}
			</span>
		</span>
	);
}

/**
 * True once a mouse or pen was on the tile around the element: the same tile
 * that tilts the drawn card (use-card-tilt.ts).
 */
function usePointed(ref: RefObject<HTMLElement | null>): boolean {
	const [pointed, setPointed] = useState(false);
	useEffect(() => {
		const element = ref.current;
		if (!element || pointed) {
			return;
		}
		const tile =
			element.closest("[data-bc-host], button, a, [role='button']") ?? element;
		const onEnter = (event: Event) => {
			if ((event as PointerEvent).pointerType !== "touch") {
				setPointed(true);
			}
		};
		tile.addEventListener("pointerenter", onEnter);
		return () => tile.removeEventListener("pointerenter", onEnter);
	}, [pointed, ref]);
	return pointed;
}

/**
 * One of titan.tf's own cards in an item tile: its still picture at once, in
 * the pose of the drawn card. One drawing is 32 KB of HTML, and a profile sent
 * two of them before its own text was there; in the feed the card came 19
 * seconds after the page on a slow phone (#1459). A card at rest looks the same
 * both ways, so a tile (`onPointer`) draws it when a mouse is there to tilt it,
 * and a larger place when it is near the screen. A card with no still has only
 * its name until it is drawn, near the screen too.
 */
export function LateBrandCard({
	label,
	now = false,
	onPointer = false,
	spec,
	still,
}: {
	label: string;
	/** Draws at once: the picture is what the page is about. */
	now?: boolean;
	/** Draws only when a mouse comes, if there is a still to show until then. */
	onPointer?: boolean;
	spec: BrandCardSpec;
	/** The still picture of the card, with the name as its text. */
	still: ReactNode;
}) {
	const box = useRef<HTMLSpanElement>(null);
	const reached = useReached(box);
	const pointed = usePointed(box);
	const name = label ? <span className="sr-only">{label}</span> : null;
	const wait = still ? <RestingStill>{still}</RestingStill> : name;
	return (
		<span className="block size-full" ref={box}>
			{now || (onPointer && still ? pointed : reached) ? (
				<Suspense fallback={wait}>
					<DrawnCard label={label} spec={spec} still={wait} />
				</Suspense>
			) : (
				wait
			)}
		</span>
	);
}
