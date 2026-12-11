import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getFeatureFlags } from "@/lib/feature-flags";

/** Where /challenges sends visitors while the `challenges` flag is off. */
const OFF_TARGET = "/contracts";

/**
 * The challenges hub (/challenges) while the `challenges` flag is on; a 307
 * to the contracts hub while it is off. It sits in a layout, outside the
 * page's loading boundary, so the redirect is a real HTTP redirect and not a
 * skeleton first. LAW modules (/challenges/law-modules) stay up: the
 * contracts hub links there.
 */
export default async function ChallengesHubLayout({
	children,
}: {
	children: ReactNode;
}) {
	const flags = await getFeatureFlags();
	if (!flags.challenges) {
		redirect(OFF_TARGET);
	}
	return children;
}
