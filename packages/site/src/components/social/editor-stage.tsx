import { cn } from "@hype/ui/lib/utils";
import type { MouseEvent, ReactNode } from "react";

/**
 * A press on Cancel or Post must not take the focus: that opened the tools
 * row, which pushed the button from under the finger, and the tap was lost.
 * Presses in a panel opened from the row bubble here too: leave those alone.
 */
export const keepFocus = (e: MouseEvent<HTMLElement>) => {
	const pressed = e.target as Element;
	if (e.currentTarget.contains(pressed) && pressed.closest("button")) {
		e.preventDefault();
	}
};

/** The box is one line high when empty: a longer prompt never runs under the pictures. */
export const ONE_LINE_PROMPT = "data-prompt:[&>:first-child]:before:truncate";

export interface EditorStageParts {
	/** Over the text: whose guestbook it is. */
	above?: ReactNode;
	/** Left of the text: the writer's picture. */
	lead: ReactNode;
	/** Under the text, over the bottom row. */
	options?: ReactNode;
}

/**
 * The text box as the whole of a window (#1552, markdown-editor.tsx): room to
 * write, and one bottom row, always there, with the tools and `actions`. The
 * text scrolls and the row stays; on a phone the drawer scrolls, with the row
 * pinned to its end.
 */
export function EditorStage({
	actions,
	children,
	className,
	counter,
	stage,
	tools,
}: {
	actions?: ReactNode;
	/** The text and what belongs to it. */
	children: ReactNode;
	className?: string;
	counter: ReactNode;
	stage: EditorStageParts;
	tools: ReactNode;
}) {
	return (
		<div className={cn("flex flex-col md:min-h-0", className)}>
			{/* The picture stays outside the part that scrolls, which would cut
			    off a hat or frame that stands out above it. On a phone the row
			    starts 16px down, so a hat stays clear of the header's buttons
			    (#2005). */}
			<div className="flex gap-3 px-4 pt-4 md:min-h-0 md:pt-2">
				{stage.lead}
				<div className="-mr-4 -ml-1 min-w-0 flex-1 pr-4 pl-1 md:overflow-y-auto">
					{stage.above}
					{children}
				</div>
			</div>
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: it only keeps the focus where it is; the buttons inside do the work */}
			{/* biome-ignore lint/a11y/noStaticElementInteractions: same */}
			<div
				className="z-10 shrink-0 bg-popover px-4 pt-1 pb-3 max-md:sticky max-md:bottom-0"
				data-drawer-footer=""
				onMouseDown={keepFocus}
			>
				{stage.options ? (
					// Under the text: past the picture and its gap.
					<div className="flex min-h-8 items-center pl-13">{stage.options}</div>
				) : null}
				<div className="flex items-center gap-2 pt-1">
					<div className="-my-1 -ml-2.5 flex min-w-0 flex-1 items-center overflow-x-auto p-1 [scrollbar-width:none]">
						{tools}
					</div>
					{counter}
					{actions}
				</div>
			</div>
		</div>
	);
}
