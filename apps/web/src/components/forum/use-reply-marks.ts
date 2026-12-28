"use client";

import type { ThreadAnswerResponse } from "@hype/contracts/forum";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import type { ReplyMarks } from "./reply-list";
import type { ThreadDetail } from "./types";
import { threadKey } from "./use-thread-actions";

/** The marks on a thread's replies, and marking its answer (#1238). */
export function useReplyMarks({
	answer,
	thread,
	viewer,
}: ThreadDetail): ReplyMarks {
	const queryClient = useQueryClient();
	const router = useRouter();
	const mark = useMutation({
		mutationFn: (commentId: string | null) =>
			api.put<ThreadAnswerResponse>(`/api/forum/threads/${thread.id}/answer`, {
				commentId,
			}),
		onError: (e) => toast.error(errorMessage(e)),
		onSuccess: (r) => {
			queryClient.setQueryData<ThreadDetail>(threadKey(thread.id), (d) =>
				d ? { ...d, answer: r.answer } : d
			);
			toast.success(
				r.answer
					? "Marked as the answer. It shows under the first post."
					: "No reply is marked as the answer now."
			);
			// The lists' Solved mark, and the page as Back and Forward show it.
			queryClient.invalidateQueries({ queryKey: ["forum"] });
			router.refresh();
		},
	});
	return {
		// The mark shows on the tap, and goes back when it fails (#1533).
		answerId: mark.isPending ? mark.variables : (answer?.id ?? null),
		archived: thread.archived,
		author: thread.author,
		onAnswer: viewer.canAnswer ? (id) => mark.mutate(id) : undefined,
		viewerIsAuthor: viewer.isAuthor,
	};
}
