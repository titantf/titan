import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { CheckIcon, PencilIcon, XIcon } from "lucide-react";

import type { ReviewResult } from "./types";

/** Closed by its author (`closed`) or by staff (`closed_mod`). */
const isClosedResult = (result: ReviewResult) =>
	result === "closed" || result === "closed_mod";

/** Accepted or closed: a vote takes no more ballots, also before its end date. */
export const isDecidedResult = (result: ReviewResult) =>
	result === "accepted" || isClosedResult(result);

/**
 * The review outcome of a vote or submission: a notice when staff accepted
 * it, what staff want changed (a mission only), a destructive notice naming who
 * closed it (and the reason), nothing while it is pending.
 */
export function ReviewResultAlert({
	accepted,
	closed,
	remarks,
	result,
}: {
	accepted: { description: string; title: string };
	/** `lead` runs into who closed it: "Closed by" + " a moderator". */
	closed: { lead: string; moderator: string; title: string };
	remarks: string;
	result: ReviewResult;
}) {
	if (result === "accepted") {
		return (
			<Alert>
				<CheckIcon />
				<AlertTitle>{accepted.title}</AlertTitle>
				<AlertDescription>{accepted.description}</AlertDescription>
			</Alert>
		);
	}
	if (result === "changes") {
		return (
			<Alert>
				<PencilIcon />
				<AlertTitle>Needs changes</AlertTitle>
				<AlertDescription>
					{remarks
						? `Staff wrote: ${remarks}`
						: "Staff asked its maker for a new version."}
				</AlertDescription>
			</Alert>
		);
	}
	if (isClosedResult(result)) {
		return (
			<Alert variant="destructive">
				<XIcon />
				<AlertTitle>{closed.title}</AlertTitle>
				<AlertDescription>
					{closed.lead}{" "}
					{result === "closed_mod" ? closed.moderator : "the author"}
					{remarks ? ` (Reason: ${remarks})` : ""}.
				</AlertDescription>
			</Alert>
		);
	}
	return null;
}
