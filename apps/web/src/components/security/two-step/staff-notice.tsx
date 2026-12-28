"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { useMe } from "@/hooks/use-me";
import { optionalPart } from "@/lib/optional-part";

import { SECURITY_PATH, SETUP_PATH } from "./destination";

/* Only staff load what the banner shows, not every page's visitors
   (scripts/webperf/bundle-budget.ts). */
const StaffNoticeCard = dynamic(
	() =>
		optionalPart(import("./staff-notice-card").then((m) => m.StaffNoticeCard)),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

/** These pages say it themselves. */
const OWN_PAGES: readonly string[] = [SECURITY_PATH, SETUP_PATH];

/**
 * The banner on top of every page for a staff member whose second step
 * (#484) is still to come. Nobody else gets it.
 */
export function StaffTwoStepNotice() {
	const pathname = usePathname();
	const gate = useMe().data?.twoStep;
	if (
		!(gate?.state === "setup" || gate?.state === "confirm") ||
		OWN_PAGES.includes(pathname)
	) {
		return null;
	}
	return <StaffNoticeCard gate={gate} />;
}
