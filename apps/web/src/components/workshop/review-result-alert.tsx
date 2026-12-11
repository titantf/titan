import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { CheckIcon, XIcon } from "lucide-react";

import type { ReviewResult } from "./types";

/** Closed by its author (`closed`) or by staff (`closed_mod`). */
const isClosedResult = (result: ReviewResult) =>
	result === "closed" || result === "closed_mod";

/**
 * The review outcome of a vote or submission: a notice when staff accepted
 * it, a destructive notice naming who closed it (and the reason), nothing
 * while it is pending.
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
