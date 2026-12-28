"use client";

import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/*
 * The home page's small cards, each in a chunk of its own: `/` serves the
 * landing page and the timeline, so whatever they import is first-load JS for
 * everyone (bundle budget). All three draw nothing until their data is in.
 */

export const DailyCard = dynamic(() =>
	optionalPart(import("./daily-card").then((m) => m.DailyCard))
);

export const PlusUpsell = dynamic(() =>
	optionalPart(import("./plus-upsell").then((m) => m.PlusUpsell))
);

export const RebirthReadyCard = dynamic(() =>
	optionalPart(
		import("@/components/rebirth/rebirth-ready-card").then(
			(m) => m.RebirthReadyCard
		)
	)
);
