"use client";

import type { ThreadDraftPart } from "@hype/contracts/social-limits";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { liveDrafts } from "@/components/social/live-drafts";
import { pollProblem, wantedPoll } from "@/components/social/poll-draft";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { errorMessage } from "@/lib/error-message";
import type { DraftSession } from "@/lib/post-draft-session";
import { toast } from "@/lib/toast";
import { threadHref } from "./thread-card";
import { flagsToSend, reactionsToSend, tagsToSend } from "./thread-flags";
import {
	type CreateThreadResponse,
	type DailyReward,
	rewardMessage,
} from "./types";
import { useForumViewer } from "./use-forum-viewer";

/**
 * Creates the thread that is written, or saves the edited one (`opened`),
 * and opens it. For the New Thread and Edit Thread form and Home's box
 * (#529). `session` is the draft of a new one.
 */
export function useSaveThread({
	allowReactions,
	message,
	onSaved,
	opened,
	session = null,
	thread,
}: {
	allowReactions: boolean;
	message: string;
	/** After the thread's page was asked for. */
	onSaved?: () => void;
	/** The edited thread, as it was when its form opened. */
	opened?: {
		allowReactions: boolean;
		id: string;
		locked: boolean;
		pinned: boolean;
		tagIds: string[];
	};
	session?: DraftSession | null;
	thread: ThreadDraftPart;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const { isAdmin } = useForumViewer();
	const attempt = useAttemptKey();
	const editedId = opened?.id;
	const { tagIds, title } = thread;
	return useMutation({
		mutationFn: () => {
			const problem = pollProblem(thread.poll);
			if (problem) {
				return Promise.reject(new Error(problem));
			}
			const body = {
				message,
				title,
				...reactionsToSend(allowReactions, opened),
				...tagsToSend(tagIds, opened),
				...(isAdmin ? flagsToSend(thread, opened) : {}),
			};
			if (editedId) {
				return api.patch<{ id: string }>(
					`/api/forum/threads/${editedId}`,
					body,
					{ idempotencyKey: attempt.keyFor({ body, id: editedId }) }
				);
			}
			const createBody = { ...body, poll: wantedPoll(thread.poll) };
			return api.post<CreateThreadResponse>("/api/forum/threads", createBody, {
				idempotencyKey: attempt.keyFor(createBody),
			});
		},
		onError: (error) => {
			if (session) {
				session.sending(false);
				liveDrafts.putBack(session);
			}
			toast.error(errorMessage(error));
		},
		onMutate: () => session?.sending(true),
		onSuccess: (result) => {
			attempt.reset();
			// The form stays as it is until the new thread's page is there.
			session?.posted().catch(() => undefined);
			queryClient.invalidateQueries({ queryKey: ["forum"] });
			const reward =
				"reward" in result ? rewardMessage(result.reward as DailyReward) : null;
			if (reward) {
				toast.success(reward);
				invalidateMe();
			} else {
				toast.success(editedId ? "Thread updated." : "Thread created.");
			}
			router.push(threadHref(result.id));
			router.refresh();
			onSaved?.();
		},
	});
}
