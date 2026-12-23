import type { ComponentProps } from "react";
import { ActionsButton } from "@/components/core/actions-button";

/**
 * The "…" of a comment: the menu's trigger, and the stand-in drawn until the
 * menu's code is in. A long press on the comment presses it (comment-item.tsx).
 */
export function CommentMenuButton(
	props: Omit<ComponentProps<typeof ActionsButton>, "label">
) {
	return (
		<ActionsButton
			className="shrink-0 text-muted-foreground"
			data-comment-menu=""
			data-tap=""
			{...props}
			label="Comment actions"
		/>
	);
}
