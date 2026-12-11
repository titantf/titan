"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import type * as React from "react";
import { createElement } from "react";

// Every sidebar part marks itself as `data-sidebar="<part>"` and
// `data-slot="sidebar-<part>"`, so apps and the sidebar's own selectors
// (`group-data-[sidebar=...]`, `has-data-[sidebar=menu-action]`) can target it.
// The two builders below are the only places that write those attributes.

const PART_WORD_RE = /(?:^|-)(\w)/g;

/** "menu-sub-item" -> "SidebarMenuSubItem", for React DevTools and errors. */
function partDisplayName(part: string) {
	return `Sidebar${part.replace(PART_WORD_RE, (_, letter: string) => letter.toUpperCase())}`;
}

/**
 * Builds a plain sidebar part: `element` with the part's base classes (the
 * caller's `className` merges after them) and its data attributes.
 * `marked: false` leaves out `data-sidebar` (the inset is not part of the
 * sidebar tree, it only carries `data-slot`).
 */
export function sidebarSlot<T extends React.ElementType>(
	element: T,
	part: string,
	baseClassName: string,
	{ marked = true }: { marked?: boolean } = {}
) {
	function SidebarSlot({
		className,
		...props
	}: React.ComponentProps<T> & { className?: string }) {
		// createElement, not JSX through a capitalised alias: the React
		// Compiler folds `const Element = element` and emits the lowercase
		// name as an intrinsic tag, so the browser drew an unknown <element>
		// where the server drew the <div> (React error #418 on /admin pages).
		return createElement(element, {
			className: cn(baseClassName, className),
			"data-sidebar": marked ? part : undefined,
			"data-slot": `sidebar-${part}`,
			...props,
		});
	}
	SidebarSlot.displayName = partDisplayName(part);
	return SidebarSlot;
}

type PartTag = "a" | "button" | "div";

/** Props of a part that can render as another element (Base UI `render`). */
export type SidebarPartProps<T extends PartTag> = useRender.ComponentProps<T> &
	React.ComponentProps<T>;

/**
 * Renders a part through Base UI `useRender`, so `render={<Link />}` swaps the
 * element. `className` is the part's final class list; `state` adds data
 * attributes next to the part's own two (for example `active`, `size`).
 */
export function useSidebarPart({
	tag,
	part,
	className,
	props,
	render,
	state,
}: {
	tag: PartTag;
	part: string;
	className: string;
	props: object;
	render: useRender.RenderProp | undefined;
	state?: Record<string, unknown>;
}) {
	return useRender({
		defaultTagName: tag,
		props: mergeProps<PartTag>(
			{ className },
			props as React.ComponentPropsWithRef<PartTag>
		),
		render,
		state: { ...state, sidebar: part, slot: `sidebar-${part}` },
	});
}

/**
 * The small square icon button pinned to the corner of a group label or a
 * menu row (`SidebarGroupAction`, `SidebarMenuAction`). Each adds its own
 * position.
 */
export const SIDEBAR_ACTION_CLASS =
	"flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground outline-hidden ring-sidebar-ring transition-transform after:absolute after:-inset-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 group-data-[collapsible=icon]:hidden md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0";
