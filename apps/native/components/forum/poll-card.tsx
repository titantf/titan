import type { PollView } from "@hype/contracts/forum";
import { router } from "expo-router";
import { Button } from "heroui-native/button";
import { cn } from "heroui-native/utils";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useApiMutation } from "@/hooks/use-api-mutation";
import { useNow } from "@/hooks/use-now";
import { formatCountdown, plural } from "@/lib/format";
import { pollEnded } from "@/lib/forum";
import { keys, paths } from "@/lib/query-keys";

type PollOption = PollView["options"][number];

/** An answer with its votes, once the reader voted or cannot vote. */
function Result({
	mine,
	option,
	total,
}: {
	mine: boolean;
	option: PollOption;
	total: number;
}) {
	const share = total > 0 ? (option.votes / total) * 100 : 0;
	return (
		<View accessible className="gap-1">
			<View className="flex-row items-center justify-between gap-3">
				<Text
					className={cn(
						"flex-1 text-foreground text-sm",
						mine && "font-semibold"
					)}
				>
					{option.name}
					{mine ? " (your vote)" : ""}
				</Text>
				<Text className="text-muted text-xs tabular-nums">
					{plural(option.votes, "vote")}
				</Text>
			</View>
			<View className="h-1.5 overflow-hidden rounded-full bg-default">
				<View
					className="h-full rounded-full bg-foreground"
					style={{ width: `${share}%` }}
				/>
			</View>
		</View>
	);
}

function Choice({
	checked,
	disabled,
	onPress,
	option,
}: {
	checked: boolean;
	disabled: boolean;
	onPress: () => void;
	option: PollOption;
}) {
	return (
		<Pressable
			accessibilityLabel={option.name}
			accessibilityRole="radio"
			accessibilityState={{ checked, disabled }}
			// react-native-web maps only the aria-* prop to the DOM.
			aria-checked={checked}
			className="min-h-11 flex-row items-center gap-3 rounded-lg bg-default px-3 py-2 active:opacity-60"
			disabled={disabled}
			onPress={onPress}
		>
			<View
				className={cn(
					"h-4 w-4 rounded-full border border-foreground",
					checked && "bg-foreground"
				)}
			/>
			<Text className="flex-1 text-foreground text-sm">{option.name}</Text>
		</Pressable>
	);
}

/** A thread's poll: the answers to pick from, or the votes so far. */
export function PollCard({
	archived,
	poll,
	signedIn,
	threadId,
}: {
	/** An archived thread is read-only: its poll shows the votes so far. */
	archived: boolean;
	poll: PollView;
	signedIn: boolean;
	threadId: string;
}) {
	const now = useNow();
	const [choice, setChoice] = useState<string | null>(null);
	const vote = useApiMutation<string, PollView>({
		invalidate: () => [keys.forumThread(threadId)],
		request: (optionId) => ({
			body: { optionId },
			method: "POST",
			path: paths.forumPollVote(threadId),
		}),
		successMessage: () => "Vote recorded.",
	});
	const ended = pollEnded(poll, now);
	const open = !(archived || ended) && poll.myVote === null;
	const ends = poll.expiresAt
		? `ends in ${formatCountdown(poll.expiresAt, now)}`
		: null;

	return (
		<View className="gap-3 rounded-lg border border-border bg-surface p-3">
			<Text className="font-semibold text-foreground">{poll.question}</Text>
			{open && signedIn
				? poll.options.map((option) => (
						<Choice
							checked={choice === option.id}
							disabled={vote.isPending}
							key={option.id}
							onPress={() => setChoice(option.id)}
							option={option}
						/>
					))
				: poll.options.map((option) => (
						<Result
							key={option.id}
							mine={poll.myVote === option.id}
							option={option}
							total={poll.totalVotes}
						/>
					))}
			{open && signedIn ? (
				<Button
					isDisabled={!choice || vote.isPending}
					onPress={() => {
						if (choice) {
							vote.mutate(choice);
						}
					}}
					size="sm"
				>
					<Button.Label>Vote</Button.Label>
				</Button>
			) : null}
			{open && !signedIn ? (
				<Button
					onPress={() => router.push("/me")}
					size="sm"
					variant="secondary"
				>
					<Button.Label>Sign in to vote</Button.Label>
				</Button>
			) : null}
			<Text className="text-muted text-xs">
				{[plural(poll.totalVotes, "vote"), ended ? "poll ended" : ends]
					.filter(Boolean)
					.join(" · ")}
			</Text>
		</View>
	);
}
