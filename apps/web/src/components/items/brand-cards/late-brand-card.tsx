"use client";

import dynamic from "next/dynamic";
import { Suspense, useRef } from "react";
import { useReached } from "@/components/worn-look/use-reached";
import { optionalPart } from "@/lib/optional-part";

import type { BrandCardSpec } from "./spec";

const BrandCard = dynamic(() =>
	optionalPart(import("./brand-card").then((m) => m.BrandCard))
);

/**
 * One of titan.tf's own cards in an item tile, drawn once the tile is near the
 * screen. One drawing is 32 KB of HTML, and a profile sent two of them before
 * its own text was there (#1459). Until then the tile has only the card's name.
 */
export function LateBrandCard({
	label,
	now = false,
	spec,
}: {
	label: string;
	/** Draws at once: the picture is what the page is about. */
	now?: boolean;
	spec: BrandCardSpec;
}) {
	const box = useRef<HTMLSpanElement>(null);
	const reached = useReached(box);
	const name = label ? <span className="sr-only">{label}</span> : null;
	return (
		<span className="block size-full" ref={box}>
			{now || reached ? (
				<Suspense fallback={name}>
					<BrandCard label={label} spec={spec} />
				</Suspense>
			) : (
				name
			)}
		</span>
	);
}
