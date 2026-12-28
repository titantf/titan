"use client";

import type { SiteAlerts } from "@hype/contracts/admin";
import dynamic from "next/dynamic";

import { optionalPart } from "@/lib/optional-part";

import { useSiteAlertsQuery } from "./site-alerts-query";

/*
 * The announcement pill is a chunk of its own (site-alert-float.tsx), so the
 * site shell's first load stays light. The server still draws it, and the
 * page keeps that pill while the chunk loads. It is fixed in the corner, over
 * the page, so nothing moves when it comes to life.
 */
const Float = dynamic(
	() =>
		optionalPart(import("./site-alert-float").then((m) => m.SiteAlertFloat)),
	{ loading: () => null }
);

/** Announcements in the corner of every page (site-alert-float.tsx). */
export function SiteAlertFloat({ initial }: { initial?: SiteAlerts | null }) {
	// The server's alerts go into the query cache here, in the shell, before
	// the page renders. The pill's chunk can suspend on the server, which then
	// draws the page first: a right column rail (SiteAlertRail) would render
	// empty there but full in the browser, where the chunk is already in
	// (React error #418, a hydration mismatch).
	useSiteAlertsQuery(initial);
	return <Float initial={initial} />;
}
