"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import { pageFirst } from "@/components/site/page-first";
import { optionalPart } from "@/lib/optional-part";

/**
 * The profile's trophy shelf as a chunk of its own: most profiles have no
 * bounty head, so the page carries its code only when there is one.
 */
export const TrophyShelfSlot = pageFirst(
	dynamic(() =>
		optionalPart(import("./trophy-shelf-card").then((m) => m.TrophyShelfCard))
	),
	<Skeleton className="h-32 rounded-xl" />
);
