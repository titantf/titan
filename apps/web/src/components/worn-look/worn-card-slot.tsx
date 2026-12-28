"use client";

import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/**
 * The profile's "Worn in game" card as a chunk of its own: most profiles have
 * no stored look, so the page carries its code only when there is one.
 */
export const WornCardSlot = dynamic(() =>
	optionalPart(import("./worn-in-game-card").then((m) => m.WornInGameCard))
);
