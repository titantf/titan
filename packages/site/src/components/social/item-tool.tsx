"use client";

import { cn } from "@hype/ui/lib/utils";
import { PackageIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, Suspense, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import type { RichEditorHandle } from "@/components/core/rich-editor";
import { itemSlots } from "@/lib/item-slots";

/**
 * The item picker of a text box (#1429): the picked item goes in at the
 * caret. Null where the site has no picker (Titan Desktop). Render `picker`
 * next to the button that calls `show`.
 */
export function useItemInsert(
	editor: RichEditorHandle | null,
	onOpenChange?: (open: boolean) => void
): { open: boolean; picker: ReactNode; show: () => void } | null {
	const [open, setOpen] = useState(false);
	const opened = useOpenedOnce(open);
	const Picker = itemSlots()?.Picker;
	if (!Picker) {
		return null;
	}
	const change = (next: boolean) => {
		setOpen(next);
		onOpenChange?.(next);
	};
	return {
		open,
		picker: opened ? (
			<Suspense fallback={null}>
				<Picker
					onOpenChange={change}
					onPick={(item) => {
						change(false);
						editor?.insertItem(item.name, item.target);
					}}
					open={open}
				/>
			</Suspense>
		) : null,
		show: () => change(true),
	};
}

/** The "Add an item" button of the composers. */
export function ItemTool({
	className,
	editor,
	iconClassName,
	onOpenChange,
}: {
	className?: string;
	editor: RichEditorHandle | null;
	iconClassName?: string;
	onOpenChange?: (open: boolean) => void;
}) {
	const items = useItemInsert(editor, onOpenChange);
	if (!items) {
		return null;
	}
	return (
		<>
			<button
				aria-expanded={items.open}
				aria-haspopup="dialog"
				aria-label="Add an item"
				className={className}
				onClick={items.show}
				// Keep the caret in the text while the tool is pressed.
				onMouseDown={(event) => event.preventDefault()}
				title="Add an item"
				type="button"
			>
				<PackageIcon aria-hidden="true" className={iconClassName} />
			</button>
			{items.picker}
		</>
	);
}

/** The item tool of a toolbar row, in texts that show items as cards. */
export function RowItemTool({
	show,
	...tool
}: ComponentProps<typeof ItemTool> & { show: boolean }) {
	return show ? <ItemTool {...tool} /> : null;
}

/** The same in a chat composer: a round button beside the text. */
export function ChatItemTool({
	editor,
	second,
	show,
}: Pick<ComponentProps<typeof ItemTool>, "editor"> & {
	/** It stands after the picture button. */
	second: boolean;
	show: boolean;
}) {
	return show ? (
		<ItemTool
			className={cn(
				"relative mb-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none after:absolute after:inset-x-0 after:-inset-y-1.5 focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/10",
				second ? "-ml-2" : "-ml-2.5"
			)}
			editor={editor}
			iconClassName="size-5"
		/>
	) : null;
}
