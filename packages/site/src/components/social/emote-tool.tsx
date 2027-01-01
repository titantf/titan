"use client";

import { cn } from "@hype/ui/lib/utils";
import { SmileIcon } from "lucide-react";
import { EmotePicker, emoteAsText } from "@/components/chat/emote-picker";
import type { RichEditorHandle } from "@/components/core/rich-editor";

const LABEL = "Add an emoji";

/** The button of a text box that puts an emoji or emote in at the caret. */
export function EmoteTool({
	className,
	iconClassName,
	onInsert,
	onOpenChange,
}: {
	className?: string;
	iconClassName?: string;
	onInsert: (text: string) => void;
	onOpenChange?: (open: boolean) => void;
}) {
	return (
		<EmotePicker
			align="start"
			onOpenChange={onOpenChange}
			onPick={(emote) => onInsert(emoteAsText(emote))}
			trigger={
				<button
					aria-label={LABEL}
					className={className}
					// Keep the caret in the text while the tool is pressed.
					onMouseDown={(event) => event.preventDefault()}
					title={LABEL}
					type="button"
				/>
			}
		>
			<SmileIcon aria-hidden="true" className={iconClassName} />
		</EmotePicker>
	);
}

/** The same in the pill of a chat: round, beside its other tools. */
export function ChatEmoteTool({
	editor,
	second,
}: {
	editor: RichEditorHandle | null;
	/** It stands after the picture button. */
	second: boolean;
}) {
	return (
		<EmoteTool
			className={cn(
				"relative mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none after:absolute after:inset-x-0 after:-inset-y-1.5 focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/10",
				second ? "-ml-2" : "-ml-2.5"
			)}
			iconClassName="size-5"
			onInsert={(text) => editor?.insertText(text)}
		/>
	);
}
