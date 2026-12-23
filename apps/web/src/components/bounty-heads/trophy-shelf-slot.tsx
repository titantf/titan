"use client";

import dynamic from "next/dynamic";

/**
 * The profile's trophy shelf as a chunk of its own: most profiles have no
 * bounty head, so the page carries its code only when there is one.
 */
export const TrophyShelfSlot = dynamic(() =>
	import("./trophy-shelf-card").then((m) => m.TrophyShelfCard)
);
