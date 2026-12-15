import type { ResizableSidebar } from "../lib/use-resizable-sidebar";

/**
 * The sidebar's right edge: drag to resize, arrow keys (Shift for bigger
 * steps), Home and End for the limits, Enter or a double-click for the
 * default width. A thin line lights up on hover, focus and drag.
 */
export function SidebarResizeHandle({
	controls,
	sidebar,
}: {
	/** Id of the sidebar element. */
	controls: string;
	sidebar: ResizableSidebar;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: an <hr> can't take focus or be dragged; a focusable separator is the ARIA window splitter pattern
		<div
			aria-controls={controls}
			aria-label="Resize sidebar"
			aria-orientation="vertical"
			className="ln-resize-handle"
			data-dragging={sidebar.dragging || undefined}
			role="separator"
			tabIndex={0}
			title="Drag to resize, double-click to reset"
			{...sidebar.handleProps}
			// Also in handleProps; spelled out so the a11y lint sees the required value.
			aria-valuenow={sidebar.width}
		/>
	);
}
