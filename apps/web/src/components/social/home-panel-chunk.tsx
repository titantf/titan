"use client";

import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/*
 * The timeline's right panel, its drawer and the birthday band, each in a chunk
 * of its own: `/` serves the landing page and the timeline, so whatever they
 * import is downloaded by signed-out visitors too, the mini chat and the
 * widget editor among it (#2932). They still render on the server. No loading
 * state, for the reason in ./feed-chunk.
 */

export const BirthdayBand = dynamic(() =>
	optionalPart(
		import("@/components/birthday/birthday-band").then((m) => m.BirthdayBand)
	)
);

export const HomePanelDrawer = dynamic(() =>
	import("@/components/home-widgets/widget-drawer").then(
		(m) => m.HomePanelDrawer
	)
);

export const WidgetList = dynamic(() =>
	import("@/components/home-widgets/widget-list").then((m) => m.WidgetList)
);
