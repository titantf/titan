"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactElement } from "react";

import { itemPhoto } from "../item-photo";
import { LateBrandCard } from "./late-brand-card";
import { type BrandCardSpec, cardPlace, drawnWithPage } from "./spec";

/** One of titan.tf's own cards; `still` is its still picture, if it has one. */
export function brandPicture(
	spec: BrandCardSpec,
	still: Omit<Parameters<typeof itemPhoto>[0], "className"> | null,
	{
		alt,
		className,
		priority,
		size,
	}: { alt: string; className?: string; priority: boolean; size: number }
): ReactElement {
	const place = cardPlace(size);
	if (still && place === "flat") {
		return itemPhoto({ ...still, className });
	}
	return (
		<span className={cn("block size-full select-none", className)}>
			<LateBrandCard
				label={alt}
				now={drawnWithPage(place, { hasStill: still !== null, priority })}
				onPointer={place === "tile"}
				spec={spec}
				still={still ? itemPhoto(still) : null}
			/>
		</span>
	);
}
