// Two-step sign-in for a staff request titan.tf refused (#484). The launcher
// has no dialog of its own: the site's page sets it up or checks it, and the
// person then presses the button again.
import {
	currentConfirm,
	subscribeConfirm,
} from "@hype/site/lib/two-step-confirm";
import { useEffect } from "react";
import { toast } from "sonner";

import { openSitePage } from "./site-pages";

export const TWO_STEP_PAGE = "/two-step?for=action";
/** Several requests refused together open the page once. */
const NOTICE_GAP_MS = 5000;

/** Answers every question with no and calls `open` for the site's page. */
export function watchTwoStep(
	open: (setup: boolean) => void,
	now: () => number = Date.now
): () => void {
	let last = Number.NEGATIVE_INFINITY;
	return subscribeConfirm(() => {
		const request = currentConfirm();
		if (!request) {
			return;
		}
		request.settle(false);
		if (now() - last >= NOTICE_GAP_MS) {
			last = now();
			open(request.details === null);
		}
	});
}

/** Mount once at the app root. */
export function useTwoStepWatch() {
	useEffect(
		() =>
			watchTwoStep((setup) => {
				toast.info(
					setup
						? "Set up two-step sign-in first, then try again."
						: "Confirm it's you first, then try again."
				);
				openSitePage(TWO_STEP_PAGE);
			}),
		[]
	);
}
