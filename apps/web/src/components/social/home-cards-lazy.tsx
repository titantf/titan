"use client";

import dynamic from "next/dynamic";
import { pageFirst } from "@/components/site/page-first";
import { optionalPart } from "@/lib/optional-part";

/*
 * The home page's small cards, each in a chunk of its own: `/` serves the
 * landing page and the timeline, so whatever they import is first-load JS for
 * everyone (bundle budget). All three draw nothing until their data is in,
 * so the page does not wait for them.
 */

export const DailyCard = pageFirst(
	dynamic(() => optionalPart(import("./daily-card").then((m) => m.DailyCard)))
);

export const PlusUpsell = pageFirst(
	dynamic(() => optionalPart(import("./plus-upsell").then((m) => m.PlusUpsell)))
);

export const RebirthReadyCard = pageFirst(
	dynamic(() =>
		optionalPart(
			import("@/components/rebirth/rebirth-ready-card").then(
				(m) => m.RebirthReadyCard
			)
		)
	)
);
