import type { Items } from "@hype/contracts/market";
import { router } from "expo-router";
import { Button } from "heroui-native/button";
import { Input } from "heroui-native/input";
import { TextArea, type TextAreaRef } from "heroui-native/text-area";
import { cn } from "heroui-native/utils";
import { useEffect, useRef } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { EmojiButton } from "@/components/forum/emoji-picker";
import { KeyboardScreen } from "@/components/keyboard-screen";
import { SignInPrompt, ToggleRow } from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useDraft } from "@/hooks/use-draft";
import { useInsertAtCursor } from "@/hooks/use-insert-at-cursor";
import { useUserId } from "@/hooks/use-me";
import {
	FORUM_MAX_TAGS,
	knownTags,
	rewardMessage,
	THREAD_MESSAGE_MAX,
	THREAD_TITLE_MAX,
	threadDraftError,
	toggleTag,
} from "@/lib/forum";
import { keys, paths } from "@/lib/query-keys";
import type { CreateThreadResponse, ForumCategoryDto } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

const EMPTY: {
	message: string;
	/** "off": nobody can react to it (#6345). */
	reactions: string;
	tagIds: string[];
	title: string;
} = {
	message: "",
	reactions: "",
	tagIds: [],
	title: "",
};

function Categories({
	items,
	onChange,
	value,
}: {
	items: ForumCategoryDto[];
	onChange: (ids: string[]) => void;
	value: string[];
}) {
	if (items.length === 0) {
		return null;
	}
	return (
		<View className="gap-2">
			<Text className="text-muted text-sm">
				Categories, up to {FORUM_MAX_TAGS}
			</Text>
			<View className="flex-row flex-wrap gap-2">
				{items.map((category) => {
					const checked = value.includes(category.id);
					const disabled = !checked && value.length >= FORUM_MAX_TAGS;
					return (
						<Pressable
							accessibilityLabel={category.name}
							accessibilityRole="checkbox"
							accessibilityState={{ checked, disabled }}
							// react-native-web maps only the aria-* prop to the DOM.
							aria-checked={checked}
							className={cn(
								"min-h-11 justify-center rounded-full px-4 py-2",
								checked ? "bg-foreground" : "bg-default",
								disabled ? "opacity-50" : "active:opacity-60"
							)}
							disabled={disabled}
							key={category.id}
							onPress={() => onChange(toggleTag(value, category.id))}
						>
							<Text
								className={cn(
									"font-medium text-sm",
									checked ? "text-background" : "text-foreground"
								)}
							>
								{category.name}
							</Text>
						</Pressable>
					);
				})}
			</View>
		</View>
	);
}

export default function NewThreadScreen() {
	const userId = useUserId();
	const { clear, draft, failed, sending, update } = useDraft("thread", EMPTY);
	const { message, reactions, title } = draft;
	const categories = useApi<Items<ForumCategoryDto>>(paths.forumCategories);
	const tagIds = knownTags(draft.tagIds, categories.data?.items);
	const box = useRef<TextAreaRef | null>(null);
	const { insert, onSelectionChange } = useInsertAtCursor({
		box,
		max: THREAD_MESSAGE_MAX,
		onChange: (text) => update({ message: text }),
		text: message,
	});
	const open = useRef<boolean>(false);
	useEffect(() => {
		open.current = true;
		return () => {
			open.current = false;
		};
	}, []);

	const create = useApiMutation<
		{
			allowReactions?: false;
			message: string;
			tagIds: string[];
			title: string;
		},
		CreateThreadResponse
	>({
		invalidate: () => [keys.forumThreads()],
		once: true,
		onError: failed,
		onMutate: (body) => sending({ message: body.message, title: body.title }),
		// Here, not per call: the toast's "Try again" must also leave the form,
		// or the same thread could be posted twice.
		onSuccess: ({ id }, body) => {
			clear({ message: body.message, title: body.title });
			if (open.current) {
				router.replace({ params: { id }, pathname: "/forum/[id]" });
			}
		},
		request: (body) => ({ body, method: "POST", path: paths.forumThreads }),
		successMessage: ({ reward }) => rewardMessage(reward) ?? "Thread posted",
	});

	if (!userId) {
		return <SignInPrompt message="Sign in to start a thread." />;
	}
	const missing = threadDraftError({ message, title });

	return (
		<KeyboardScreen>
			<ScrollView
				className="flex-1 bg-background"
				contentContainerClassName="gap-4 p-4"
				keyboardShouldPersistTaps="handled"
			>
				<Input
					accessibilityLabel="Title"
					className="android:[elevation:0]"
					editable={!create.isPending}
					maxLength={THREAD_TITLE_MAX}
					onChangeText={(text) => update({ title: text })}
					placeholder="Title"
					value={title}
				/>
				<Categories
					items={categories.data?.items ?? []}
					onChange={(ids) => update({ tagIds: ids })}
					value={tagIds}
				/>
				<TextArea
					accessibilityLabel="Thread content"
					className="min-h-48 android:[elevation:0]"
					editable={!create.isPending}
					maxLength={THREAD_MESSAGE_MAX}
					onChangeText={(text) => update({ message: text })}
					onSelectionChange={onSelectionChange}
					placeholder="What do you want to talk about?"
					ref={box}
					value={message}
				/>
				<View className="-my-2 -ml-2.5 flex-row">
					<EmojiButton disabled={create.isPending} onInsert={insert} />
				</View>
				<View className="-mx-4">
					<ToggleRow
						description="Players can add an emoji or emote to it and its replies"
						disabled={create.isPending}
						label="Allow reactions"
						onChange={(on) => update({ reactions: on ? "" : "off" })}
						value={reactions !== "off"}
					/>
				</View>
				<Button
					accessibilityHint={missing ?? undefined}
					isDisabled={missing !== null || create.isPending}
					onPress={() =>
						create.mutate({
							...(reactions === "off" ? { allowReactions: false } : {}),
							message: message.trim(),
							tagIds,
							title: title.trim(),
						})
					}
				>
					<Button.Label>
						{create.isPending ? "Posting…" : "Post thread"}
					</Button.Label>
				</Button>
			</ScrollView>
		</KeyboardScreen>
	);
}
