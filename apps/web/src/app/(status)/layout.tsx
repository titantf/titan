import type { Metadata } from "next";
import type { ReactNode } from "react";

import { StatusHeader } from "@/components/core/status-header";
import { NOINDEX } from "@/lib/seo";

/** Status screens (banned, maintenance, setup) stay out of search. */
export const metadata: Metadata = NOINDEX;

/**
 * Minimal layout for full-page status screens (banned, maintenance,
 * onboarding): only the Titan lockup over them.
 */
export default function StatusLayout({ children }: { children: ReactNode }) {
	return (
		<div className="min-h-svh">
			<StatusHeader />
			<main>{children}</main>
		</div>
	);
}
