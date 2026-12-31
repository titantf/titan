"use client";

import {
	type ComponentProps,
	cloneElement,
	type ReactElement,
	type ReactNode,
} from "react";
import { ActionMenu, type MenuAction } from "@/components/core/action-menu";

/*
 * The forum hotbar's menus. A chunk of its own: markdown-editor.tsx draws
 * stand-in toolbar buttons and mounts each one, open, on its first press
 * (see core/lazy-menu.tsx). A drop menu on a computer, a bottom sheet (half
 * the screen at most) on a phone (core/action-menu.tsx).
 */

const HEADER_LEVELS = [1, 2, 3, 4, 5, 6] as const;
const COLORS = ["red", "green", "orange", "blue", "dark", "light"] as const;

/** A hotbar menu: `trigger` is the toolbar button, `icon` its icon. */
function ToolMenu({
	trigger,
	icon,
	title,
	actions,
}: {
	trigger: ReactElement;
	icon: ReactNode;
	/** The sheet's heading on phones. */
	title: string;
	actions: MenuAction[];
}) {
	return (
		<ActionMenu
			actions={actions}
			className="w-40"
			title={title}
			trigger={
				cloneElement(trigger, {}, icon) as ReactElement<
					ComponentProps<"button">
				>
			}
		/>
	);
}

export function HeadersMenu({
	trigger,
	icon,
	onPick,
}: {
	trigger: ReactElement;
	icon: ReactNode;
	onPick: (level: number) => void;
}) {
	return (
		<ToolMenu
			actions={HEADER_LEVELS.map((n) => ({
				icon: null,
				id: `h${n}`,
				label: `Header ${n}`,
				onSelect: () => onPick(n),
			}))}
			icon={icon}
			title="Headers"
			trigger={trigger}
		/>
	);
}

export function ColorsMenu({
	trigger,
	icon,
	onPick,
}: {
	trigger: ReactElement;
	icon: ReactNode;
	onPick: (color: (typeof COLORS)[number]) => void;
}) {
	return (
		<ToolMenu
			actions={COLORS.map((c) => ({
				icon: null,
				id: c,
				label: <span className="capitalize">{c}</span>,
				onSelect: () => onPick(c),
			}))}
			icon={icon}
			title="Colours"
			trigger={trigger}
		/>
	);
}
