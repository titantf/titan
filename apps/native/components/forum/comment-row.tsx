import { cn } from "heroui-native/utils";
import { Pressable, Text, View } from "react-native";

import { Avatar } from "@/components/ui";
import { useNow } from "@/hooks/use-now";
import { htmlToText, plural, timeAgo } from "@/lib/format";
import type { ForumRow } from "@/lib/forum";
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

/** One comment or reply; `onReply` is absent where nobody can reply. */
export function CommentRow({
	highlighted,
	onReply,
	row: { comment, depth },
}: {
	highlighted: boolean;
	onReply?: (comment: ForumComment) => void;
	row: ForumRow;
}) {
	return (
		<View
			className={cn(
				"gap-2 border-border border-b py-3 pr-4",
				highlighted && "bg-surface-tertiary"
			)}
			style={{ paddingLeft: 16 + Math.min(depth, MAX_INDENT) * 16 }}
		>
			<Byline author={comment.author} date={comment.createdAt} />
			<Text className="text-foreground text-sm leading-5" selectable>
				{htmlToText(comment.html)}
			</Text>
			<View className="flex-row items-center gap-4">
				{comment.likes > 0 ? (
					<Text className="text-muted text-xs">
						{plural(comment.likes, "like")}
					</Text>
				) : null}
				{onReply ? (
					<Pressable
						accessibilityLabel={`Reply to ${comment.author.name}`}
						accessibilityRole="button"
						className="active:opacity-60"
						hitSlop={12}
						onPress={() => onReply(comment)}
					>
						<Text className="font-medium text-muted text-xs">Reply</Text>
					</Pressable>
				) : null}
			</View>
		</View>
	);
}
