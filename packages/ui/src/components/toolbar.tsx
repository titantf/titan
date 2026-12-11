"use client";

import { Toolbar as ToolbarPrimitive } from "@base-ui/react/toolbar";
import { cn } from "cn";

/**
 * WAI-ARIA toolbar: one Tab stop, arrow keys (Home / End) move between the
 * items (roving tabindex). Compose items with `render`, e.g.
 * `<TooltipTrigger render={<ToolbarButton render={<Button … />} />} />`.
 */
function Toolbar({ className, ...props }: ToolbarPrimitive.Root.Props) {
	return (
		<ToolbarPrimitive.Root
			className={cn("flex flex-wrap items-center gap-0.5", className)}
			data-slot="toolbar"
			{...props}
		/>
	);
}

function ToolbarButton(props: ToolbarPrimitive.Button.Props) {
	return <ToolbarPrimitive.Button data-slot="toolbar-button" {...props} />;
}

function ToolbarGroup({ className, ...props }: ToolbarPrimitive.Group.Props) {
	return (
		<ToolbarPrimitive.Group
			className={cn("flex items-center gap-0.5", className)}
			data-slot="toolbar-group"
			{...props}
		/>
	);
}

export { Toolbar, ToolbarButton, ToolbarGroup };
