"use client";

import type {
	SponsoredQuestCreateInput,
	SponsoredQuestCreateResult,
} from "@hype/contracts/sponsored-quests";
import { useMutation } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";

/**
 * Pay for a quest and send it to staff. `refresh` reads the balance and the
 * quests again, after a refusal and a lost answer too: another tab may have
 * spent the credits, or this one may have sent it after all (#6091).
 */
export function useSendQuest(refresh: () => void, onSent: () => void) {
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (body: SponsoredQuestCreateInput) =>
			api.post<SponsoredQuestCreateResult>("/api/sponsored-quests", body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toast.error(errorMessage(error));
		},
		onSettled: refresh,
		onSuccess: () => {
			attempt.reset();
			toast.success("Sent to staff");
			onSent();
		},
	});
}
