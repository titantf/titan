"use client";

import dynamic from "next/dynamic";

import { useMe } from "@/hooks/use-me";
import { optionalPart } from "@/lib/optional-part";

// Only a member who wears an own design loads it. The server draws it too, so
// the first paint has it.
const OwnSiteScene = dynamic(
	() => optionalPart(import("./own-site-scene").then((m) => m.OwnSiteScene)),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

/** The viewer's own design behind every page, while they wear it there. */
export function OwnSite() {
	const own = useMe().data?.flair?.siteOwn;
	return own ? <OwnSiteScene look={own.look} /> : null;
}
