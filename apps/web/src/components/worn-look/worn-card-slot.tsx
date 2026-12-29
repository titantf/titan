"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import { pageFirst } from "@/components/site/page-first";
import { optionalPart } from "@/lib/optional-part";

/**
 * The profile's "Worn in game" card as a chunk of its own: most profiles have
 * no stored look, so the page carries its code only when there is one.
 */
export const WornCardSlot = pageFirst(
	dynamic(() =>
		optionalPart(import("./worn-in-game-card").then((m) => m.WornInGameCard))
	),
	<Skeleton className="aspect-[4/5] rounded-xl" />
);
