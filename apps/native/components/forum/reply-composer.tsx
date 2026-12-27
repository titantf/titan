import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { TextArea, type TextAreaRef } from "heroui-native/text-area";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useApiMutation } from "@/hooks/use-api-mutation";
import { COMMENT_MAX, rewardMessage } from "@/lib/forum";
import { keys, paths } from "@/lib/query-keys";
import type { CreateCommentResponse, ForumComment } from "@/lib/types";

/** The box under a thread: a new comment, or an answer to `replyTo`. */
export function ReplyComposer({
	onCancelReply,
	onPosted,
	replyTo,
	threadId,
}: {
	onCancelReply: () => void;
	onPosted: (comment: ForumComment) => void;
	replyTo: ForumComment | null;
	threadId: string;
}) {
	const muted = useThemeColor("muted");
	const input = useRef<TextAreaRef | null>(null);
	const [text, setText] = useState("");
	const content = text.trim();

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
		// Also after the toast's "Try again": the text must not be sent twice.
		onSuccess: ({ comment }) => {
			setText("");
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
	useEffect(() => {
		if (replyId) {
			input.current?.focus();
		}
	}, [replyId]);

	return (
		<View className="gap-2 px-3 pt-2">
			{replyTo ? (
				<View className="flex-row items-center justify-between gap-2">
					<Text className="flex-1 text-muted text-xs" numberOfLines={1}>
						Replying to {replyTo.author.name}
					</Text>
					<Pressable
						accessibilityLabel="Stop replying to this comment"
						accessibilityRole="button"
						className="active:opacity-60"
						hitSlop={12}
						onPress={onCancelReply}
					>
						<Ionicons color={muted} name="close" size={16} />
					</Pressable>
				</View>
			) : null}
			<View className="flex-row items-end gap-2">
				<TextArea
					accessibilityLabel={
						replyTo ? `Reply to ${replyTo.author.name}` : "Write a comment"
					}
					className="h-auto max-h-32 min-h-11"
					containerClassName="flex-1"
					editable={!post.isPending}
					maxLength={COMMENT_MAX}
					onChangeText={setText}
					placeholder={replyTo ? "Write a reply" : "Write a comment"}
					ref={input}
					value={text}
				/>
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
