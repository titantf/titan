import type { OwnReaction } from "@hype/contracts/reaction-state";
import { cn } from "heroui-native/utils";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { ForumText } from "@/components/forum/forum-text";
import { ReactionRow } from "@/components/forum/reactions";
import { Avatar } from "@/components/ui";
import { useNow } from "@/hooks/use-now";
import { timeAgo } from "@/lib/format";
import type { ForumRow } from "@/lib/forum";
import type { Box } from "@/lib/reactions";
import type { ForumAuthor, ForumComment } from "@/lib/types";

/** Deeper replies stay at this step, so their text keeps its width. */
const MAX_INDENT = 3;

export function Byline({
	author,
	date,
}: {
	author: ForumAuthor;
	date: string;
}) {
	const now = useNow();
	return (
		<View className="flex-row items-center gap-2">
			<Avatar size={24} uri={author.avatar} />
			<Text
				className="shrink font-medium text-foreground text-sm"
				numberOfLines={1}
			>
				{author.name}
			</Text>
			<Text className="text-muted text-xs">{timeAgo(date, now)}</Text>
		</View>
	);
}

/** Why a comment is folded, as on the website. */
const FOLD_TEXT: Record<NonNullable<ForumComment["fold"]>, string> = {
	reported: "You reported this comment.",
	reviewing: "Hidden while moderators review reports about it.",
};

/** The text, or why it is folded with a way to read it anyway. */
function CommentText({ comment: { fold, html } }: { comment: ForumComment }) {
	const [open, setOpen] = useState(false);
	if (!fold || open) {
		return (
			<ForumText className="text-foreground text-sm leading-5" html={html} />
		);
	}
	return (
		<View>
			<Text className="text-muted text-sm">{FOLD_TEXT[fold]}</Text>
			<Pressable
				accessibilityRole="button"
				className="min-h-11 justify-center self-start active:opacity-60"
				onPress={() => setOpen(true)}
			>
				<Text className="font-medium text-muted text-xs">Show anyway</Text>
			</Pressable>
		</View>
	);
}

/** One comment or reply; what the viewer cannot do here is absent. */
export function CommentRow({
	highlighted,
	onLike,
	onOpenTray,
	onReact,
	onReply,
	row: { comment, depth },
}: {
	highlighted: boolean;
	onLike?: (comment: ForumComment) => void;
	/** The heart was held, or the button for reactions pressed (#6345). */
	onOpenTray?: (comment: ForumComment, anchor: Box) => void;
	onReact?: (comment: ForumComment, reaction: OwnReaction) => void;
	onReply?: (comment: ForumComment) => void;
	row: ForumRow;
}) {
	return (
		<View
			className={cn(
				"gap-1 border-border border-b pt-3 pr-4 pb-1",
				highlighted && "bg-surface-tertiary"
			)}
			style={{ paddingLeft: 16 + Math.min(depth, MAX_INDENT) * 16 }}
		>
			<Byline author={comment.author} date={comment.createdAt} />
			<CommentText comment={comment} />
			<ReactionRow
				groups={comment.reactions}
				heart={{
					count: comment.likes,
					liked: comment.liked,
					onToggle: onLike ? () => onLike(comment) : undefined,
				}}
				label={`React to ${comment.author.name}`}
				onOpen={
					onOpenTray ? (anchor) => onOpenTray(comment, anchor) : undefined
				}
				onReact={onReact ? (reaction) => onReact(comment, reaction) : undefined}
			>
				{onReply ? (
					<Pressable
						accessibilityLabel={`Reply to ${comment.author.name}`}
						accessibilityRole="button"
						className="h-11 min-w-11 justify-center active:opacity-60"
						onPress={() => onReply(comment)}
					>
						<Text className="font-medium text-muted text-xs">Reply</Text>
					</Pressable>
				) : null}
			</ReactionRow>
		</View>
	);
}
