"use client";

import { createContext, use } from "react";

/** The posts that fit on the first screen of a phone. */
export const FIRST_SCREEN = 4;

/** Where a post stands in its feed when the page opens. */
export type FeedPlace = "first" | "screen" | "below";

/** The place of the post at `index`; -1 is a post that is not near the top. */
export function feedPlace(index: number): FeedPlace {
	if (index === 0) {
		return "first";
	}
	return index > 0 && index < FIRST_SCREEN ? "screen" : "below";
}

/**
 * Around each post of a feed. A picture on the first screen is the largest
 * thing there, so its post asks for it with the HTML and not after every script
 * (#1459): item pictures for the whole first screen, as they are small, and
 * photos for the first post only.
 */
export const LeadPost = createContext<FeedPlace>("below");

export const useLeadPost = () => use(LeadPost);
