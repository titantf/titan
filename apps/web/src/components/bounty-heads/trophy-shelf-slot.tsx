"use client";

import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/**
 * The profile's trophy shelf as a chunk of its own: most profiles have no
 * bounty head, so the page carries its code only when there is one.
 */
export const TrophyShelfSlot = dynamic(() =>
	optionalPart(import("./trophy-shelf-card").then((m) => m.TrophyShelfCard))
);
