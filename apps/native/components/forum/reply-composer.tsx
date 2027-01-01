import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { TextArea, type TextAreaRef } from "heroui-native/text-area";
import { useEffect, useRef } from "react";
import { Pressable, Text, View } from "react-native";

import { EmojiButton } from "@/components/forum/emoji-picker";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useDraft } from "@/hooks/use-draft";
import { useInsertAtCursor } from "@/hooks/use-insert-at-cursor";
import { COMMENT_MAX, rewardMessage } from "@/lib/forum";
import { keys, paths } from "@/lib/query-keys";
import type { CreateCommentResponse, ForumComment } from "@/lib/types";

/** The comment that is answered. */
export interface ReplyTarget {
	id: string;
	name: string;
	/** Came back with a saved text: the keyboard stays closed. */
	restored?: boolean;
}

const EMPTY = { replyToId: "", replyToName: "", text: "" };

/** The box under a thread: a new comment, or an answer to `replyTo`. */
export function ReplyComposer({
	onCancelReply,
	onPosted,
	onRestored,
	replyTo,
	threadId,
}: {
	onCancelReply: () => void;
	onPosted: (comment: ForumComment) => void;
	/** The saved text answered this comment. */
	onRestored: (target: ReplyTarget) => void;
	replyTo: ReplyTarget | null;
	threadId: string;
}) {
	const muted = useThemeColor("muted");
	const input = useRef<TextAreaRef | null>(null);
	const { clear, draft, failed, sending, update } = useDraft(
		`comment.${threadId}`,
		EMPTY,
		({ replyToId, replyToName }) => {
			if (replyToId) {
				onRestored({ id: replyToId, name: replyToName, restored: true });
			}
		}
	);
	const content = draft.text.trim();

	const post = useApiMutation<
		{ content: string; replyTo: string | null },
		CreateCommentResponse
	>({
		invalidate: () => [
			keys.forumComments(threadId),
			keys.forumThread(threadId),
			keys.forumThreads(),
		],
		once: true,
		onError: failed,
		onMutate: (body) => sending({ text: body.content }),
		// Also after the toast's "Try again": the text must not be sent twice.
		onSuccess: ({ comment }, body) => {
			clear({ text: body.content });
			onPosted(comment);
		},
		request: (body) => ({
			body,
			method: "POST",
			path: paths.forumComments(threadId),
		}),
		successMessage: ({ reward }) => rewardMessage(reward) ?? "Reply posted",
	});

	const replyId = replyTo?.id;
	const picked = replyTo !== null && !replyTo.restored;
	useEffect(() => {
		if (replyId && picked) {
			input.current?.focus();
		}
	}, [picked, replyId]);

	const target = {
		replyToId: replyId ?? "",
		replyToName: replyTo?.name ?? "",
	};
	// Another comment picked, or none, with the text already written.
	useEffect(() => {
		if (content && draft.replyToId !== target.replyToId) {
			update(target);
		}
	});

	const write = (text: string) =>
		update(text.trim() ? { ...target, text } : { ...EMPTY, text });
	const { insert, onSelectionChange } = useInsertAtCursor({
		box: input,
		max: COMMENT_MAX,
		onChange: write,
		text: draft.text,
	});

	return (
		<View className="gap-2 px-4 py-2">
			{replyTo ? (
				<View className="flex-row items-center justify-between gap-2">
					<Text className="flex-1 text-muted text-xs" numberOfLines={1}>
						Replying to {replyTo.name}
					</Text>
					<Pressable
						accessibilityLabel="Stop replying to this comment"
						accessibilityRole="button"
						className="-my-2 -mr-3 min-h-11 min-w-11 items-center justify-center active:opacity-60"
						onPress={onCancelReply}
					>
						<Ionicons color={muted} name="close" size={16} />
					</Pressable>
				</View>
			) : null}
			<View className="flex-row items-end gap-1">
				<TextArea
					accessibilityLabel={
						replyTo ? `Reply to ${replyTo.name}` : "Write a comment"
					}
					className="h-auto max-h-32 min-h-11 android:[elevation:0]"
					containerClassName="flex-1"
					editable={!post.isPending}
					maxLength={COMMENT_MAX}
					onChangeText={write}
					onSelectionChange={onSelectionChange}
					placeholder={replyTo ? "Write a reply" : "Write a comment"}
					ref={input}
					value={draft.text}
				/>
				<EmojiButton disabled={post.isPending} onInsert={insert} />
				<Button
					accessibilityLabel="Post reply"
					isDisabled={!content || post.isPending}
					onPress={() => post.mutate({ content, replyTo: replyId ?? null })}
				>
					<Button.Label>Post</Button.Label>
				</Button>
			</View>
		</View>
	);
}
