"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { InputGroup, InputGroupAddon } from "@hype/ui/components/input-group";
import { PlainInput } from "@hype/ui/components/plain-input";
import { showLitRow, useLitRow } from "@hype/ui/hooks/use-lit-row";
import { Command as CommandPrimitive } from "cmdk";
import { cn } from "cn";
import { CheckIcon, SearchIcon } from "lucide-react";
import type * as React from "react";
import { useRef } from "react";

function Command({
	className,
	...props
}: React.ComponentProps<typeof CommandPrimitive>) {
	return (
		<CommandPrimitive
			className={cn(
				"flex size-full flex-col overflow-hidden rounded-xl! bg-popover p-1 text-popover-foreground",
				className
			)}
			data-slot="command"
			{...props}
		/>
	);
}

function CommandDialog({
	title = "Command Palette",
	description = "Search for a command to run...",
	children,
	className,
	showCloseButton = false,
	...props
}: Omit<React.ComponentProps<typeof Dialog>, "children"> & {
	title?: string;
	description?: string;
	className?: string;
	showCloseButton?: boolean;
	children: React.ReactNode;
}) {
	return (
		<Dialog {...props}>
			<DialogHeader className="sr-only">
				<DialogTitle>{title}</DialogTitle>
				<DialogDescription>{description}</DialogDescription>
			</DialogHeader>
			<DialogContent
				className={cn(
					"top-1/4 translate-y-0 overflow-hidden rounded-xl! p-0 sm:max-w-xl",
					className
				)}
				showCloseButton={showCloseButton}
			>
				{/* cmdk's input, list and items read the store of a <Command> root:
				    without it opening the dialog throws (reading 'subscribe'). */}
				{/* `label` names cmdk's input (it renders an empty <label> without). */}
				<Command label={title}>{children}</Command>
			</DialogContent>
		</Dialog>
	);
}

/** The keys that move the lit row. */
const MOVES = new Set(["ArrowDown", "ArrowUp", "End", "Home"]);

function CommandInput({
	className,
	onKeyDown,
	...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
	const box = useRef<HTMLDivElement>(null);
	const litRow = useLitRow(box);
	return (
		<div className="p-1 pb-0" data-slot="command-input-wrapper" ref={box}>
			<InputGroup className="h-14! rounded-lg! border-transparent bg-transparent! shadow-none! *:data-[slot=input-group-addon]:pl-3!">
				{/* cmdk's props land on the steady box: typing never jumps (#988). */}
				<CommandPrimitive.Input
					asChild
					className={cn(
						"w-full text-lg outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
						className
					)}
					data-slot="command-input"
					onKeyDown={(event) => {
						onKeyDown?.(event);
						if (MOVES.has(event.key)) {
							// By the next frame the new row is lit.
							requestAnimationFrame(() =>
								showLitRow(box.current?.closest("[cmdk-root]"))
							);
						}
					}}
					{...props}
				>
					<PlainInput aria-activedescendant={litRow} />
				</CommandPrimitive.Input>
				<InputGroupAddon>
					<SearchIcon className="size-5 shrink-0 opacity-60" />
				</InputGroupAddon>
			</InputGroup>
		</div>
	);
}

function CommandList({
	className,
	...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
	return (
		<CommandPrimitive.List
			className={cn(
				"no-scrollbar max-h-[min(24rem,55dvh)] scroll-py-1 overflow-y-auto overflow-x-hidden outline-none",
				className
			)}
			data-slot="command-list"
			{...props}
		/>
	);
}

function CommandEmpty({
	className,
	...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
	return (
		<CommandPrimitive.Empty
			className={cn("py-6 text-center text-sm", className)}
			data-slot="command-empty"
			{...props}
		/>
	);
}

function CommandGroup({
	className,
	...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
	return (
		<CommandPrimitive.Group
			className={cn(
				"overflow-hidden p-1 text-foreground **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground **:[[cmdk-group-heading]]:text-xs",
				className
			)}
			data-slot="command-group"
			{...props}
		/>
	);
}

function CommandSeparator({
	className,
	...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
	return (
		<CommandPrimitive.Separator
			className={cn("-mx-1 h-px bg-border", className)}
			data-slot="command-separator"
			{...props}
		/>
	);
}

/**
 * A 40px row with the site sidebar's highlight: the `muted` fill in a full
 * pill. cmdk moves its one selected row with the pointer and the arrow keys
 * alike, so hover and keyboard share that single highlight (no `hover:`
 * fill of its own, which would leave a second one). In dark mode `muted` is
 * the popover's own colour, so there the fill is `accent`, one step up, the
 * highlight the site's menus use.
 */
function CommandItem({
	className,
	children,
	...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
	return (
		<CommandPrimitive.Item
			className={cn(
				"group/command-item relative flex min-h-10 cursor-default select-none items-center gap-3 rounded-full px-3 py-2 text-sm outline-hidden transition-colors data-[disabled=true]:pointer-events-none data-selected:bg-muted data-selected:text-foreground data-[disabled=true]:opacity-50 dark:data-selected:bg-accent [&_svg:not([class*='size-'])]:size-[18px] [&_svg]:pointer-events-none [&_svg]:shrink-0 data-selected:*:[svg]:text-foreground",
				className
			)}
			data-slot="command-item"
			{...props}
		>
			{children}
			<CheckIcon className="ml-auto opacity-0 group-data-[checked=true]/command-item:opacity-100 [[data-slot=command-shortcut]~&]:hidden" />
		</CommandPrimitive.Item>
	);
}

function CommandShortcut({
	className,
	...props
}: React.ComponentProps<"span">) {
	return (
		<span
			className={cn(
				"ml-auto text-muted-foreground text-xs tracking-widest group-data-selected/command-item:text-foreground",
				className
			)}
			data-slot="command-shortcut"
			{...props}
		/>
	);
}

export {
	Command,
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut,
};
