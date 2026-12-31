"use client";

import { Button } from "@hype/ui/components/button";

import { StatusScreen } from "@/components/core/status-screen";

/**
 * What the error boundary shows for a page that waits for the 16+ answer
 * (lib/age-required.ts) in a tab that does not know it yet: loading the page
 * again brings the question. Not a broken page, so it has no code, no ref and
 * no `data-error-boundary` mark.
 */
export function AgeRequiredScreen() {
	return (
		<StatusScreen
			art="veterans"
			description="Titan is for players aged 16 and older."
			title="Confirm your age"
		>
			<Button onClick={() => window.location.reload()} size="sm">
				Continue
			</Button>
		</StatusScreen>
	);
}
