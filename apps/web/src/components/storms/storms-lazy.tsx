"use client";

import dynamic from "next/dynamic";

import { optionalPart } from "@/lib/optional-part";

// The Overcharge Storm (#1973) is not what a page is opened for: its code
// comes after the first load.

/** The banner of a running Storm, on every page. */
export const StormFloat = dynamic(
	() => optionalPart(import("./storm-float").then((m) => m.StormFloat)),
	{ ssr: false }
);

export const EventsStorm = dynamic(() =>
	import("./storm-cards").then((m) => m.EventsStorm)
);

export const ServersStorm = dynamic(() =>
	import("./storm-cards").then((m) => m.ServersStorm)
);
