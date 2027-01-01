"use client";

import { Button } from "@hype/ui/components/button";
import { CheckIcon } from "lucide-react";

import { useMe } from "@/hooks/use-me";
import { toast } from "@/lib/toast";

import type { EventItem } from "./types";
import { useEventAnswer } from "./use-event-answer";
import { REMINDER_NOTE, startsSoon } from "./utils";

/**
 * Register on the card of an event that has not started (#2030): the same as
 * the big button on its page. Once answered, the card shows the answer instead.
 */
export function RegisterButton({ event }: { event: EventItem }) {
	const me = useMe();
	const answer = useEventAnswer(event.id);
	const open =
		event.canRegister && !event.live && Date.parse(event.startAt) > Date.now();
	if (!(me.data && open) || event.myRsvp) {
		return null;
	}
	return (
		<Button
			aria-label={`Register for ${event.title}`}
			busy={answer.isPending}
			onClick={() =>
				answer.mutate("yes", {
					onSuccess: () =>
						toast.success(
							startsSoon(event, Date.now())
								? "You're going. It starts in less than 30 minutes."
								: `You're going. ${REMINDER_NOTE}`
						),
				})
			}
			size="sm"
			variant="secondary"
		>
			<CheckIcon /> Register
		</Button>
	);
}
