"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useComposer } from "@/components/composer/composer-context";
import { requestComposerReply } from "@/components/composer/composer-events";
import type { FeedComment } from "@/components/social/types";
import { moveFocus, scrollBehavior } from "@/lib/a11y";
import { commentsKey } from "./comments-query";
import { quoteMarkdown } from "./quote";
import { REPLY_INPUT_ID } from "./reply-input";
import { addPosted, withoutReply } from "./reply-sort";
import { replyComment } from "./reply-source";
import type { CommentItem } from "./types";
import { useReplyReactions } from "./use-reply-reactions";

/** Answering in a thread, on its page and on the page of one reply (#224). */
export function useThreadReplies(
	threadId: string,
	onChanged: () => void,
	/** The reply whose own page this is. */
	focusId?: string
) {
	const queryClient = useQueryClient();
	const bar = useComposer();
	const [replyTo, setReplyTo] = useState<FeedComment | null>(null);
	// A quote on its way into the reply box, which keeps the text (#1233).
	const [quoted, setQuoted] = useState<string | null>(null);
	// Written on this visit: shown at once, however deep they are and even
	// when their page of a long thread is not loaded yet.
	const [posted, setPosted] = useState<FeedComment[]>([]);
	const readAgain = () => {
		queryClient.invalidateQueries({ queryKey: commentsKey(threadId) });
	};
	const refresh = () => {
		readAgain();
		onChanged();
	};
	const reaction = useReplyReactions({
		focusId,
		onSaved: (id, reactions) =>
			setPosted((list) =>
				list.map((c) => (c.id === id ? { ...c, reactions } : c))
			),
		refresh: readAgain,
		threadId,
	});
	const openBox = () => {
		if (bar) {
			requestComposerReply();
			return;
		}
		document
			.querySelector("#reply")
			?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
		moveFocus(`#${REPLY_INPUT_ID}`);
	};
	/** Puts `html`, words of `comment`, in the reply box as a quote. */
	const addQuoted = (
		comment: FeedComment,
		html: string,
		answers: FeedComment | null
	) => {
		setQuoted(
			quoteMarkdown({
				html,
				id: comment.id,
				name: comment.author.name,
				threadId,
			})
		);
		// A second quote does not change who is being answered.
		setReplyTo((current) => current ?? answers);
		openBox();
	};
	return {
		cancelReply: () => setReplyTo(null),
		mine: new Set(posted.map((c) => c.id)),
		onDeleted: (id: string) => {
			setPosted((list) => withoutReply(list, id));
			refresh();
		},
		onEdited: (edited: FeedComment) => {
			setPosted((list) => list.map((c) => (c.id === edited.id ? edited : c)));
			refresh();
		},
		onPosted: (comment: CommentItem) => {
			setPosted((list) => [...list, replyComment(comment, threadId, true)]);
			refresh();
		},
		onQuoted: () => setQuoted(null),
		/** Quotes a reply and answers it. */
		quote: (comment: FeedComment) => addQuoted(comment, comment.html, comment),
		quoted,
		/** Quotes words of a reply; `answers`: the reply this one goes under. */
		quoteWords: addQuoted,
		/** Adds the viewer's reaction to a reply, or takes it back (#1235). */
		react: reaction.mutate,
		replyTo,
		/** Opens the reply box. Null: for what the page is about. */
		startReply: (comment: FeedComment | null) => {
			setReplyTo(comment);
			openBox();
		},
		/** The loaded replies, and the viewer's new ones that are not in them. */
		withPosted: (loaded: FeedComment[], newestFirst = false) =>
			addPosted(loaded, posted, newestFirst),
	};
}

export type ThreadReplies = ReturnType<typeof useThreadReplies>;
