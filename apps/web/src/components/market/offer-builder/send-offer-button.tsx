"use client";

import { Button } from "@hype/ui/components/button";
import { FieldError } from "@hype/ui/components/field";
import { useState } from "react";

/**
 * "Send trade offer" stays enabled (useFormErrors convention): an offer that
 * cannot be sent (empty, or credits for gems) is explained inline instead of
 * a silently disabled button.
 */
export function SendOfferButton({
	blocker,
	pending,
	onSend,
}: {
	/** Why the offer cannot be sent (offerBlocker), or null. */
	blocker: string | null;
	onSend: () => void;
	pending: boolean;
}) {
	const [error, setError] = useState<string | null>(null);
	const shown = blocker ? error : null;
	return (
		<div className="space-y-1">
			<Button
				aria-describedby={shown ? "send-offer-error" : undefined}
				disabled={pending}
				onClick={() => {
					if (blocker) {
						setError(blocker);
						return;
					}
					setError(null);
					onSend();
				}}
			>
				{pending ? "Sending…" : "Send trade offer"}
			</Button>
			{shown ? <FieldError id="send-offer-error">{shown}</FieldError> : null}
		</div>
	);
}
