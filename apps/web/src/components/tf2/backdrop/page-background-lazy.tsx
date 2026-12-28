"use client";

/* The player's page background for the page shell (the site layout), loaded
   after the page shows, so the shell's first load carries none of it (the
   bundle budget, scripts/webperf/bundle-budget.ts). It shows nothing on the
   server anyway: the picture is read on the device. */

import dynamic from "next/dynamic";

import { optionalPart } from "@/lib/optional-part";

export const PageBackgroundLayer = dynamic(
	() =>
		optionalPart(
			import("./page-background").then((m) => m.PageBackgroundLayer)
		),
	{ ssr: false }
);
