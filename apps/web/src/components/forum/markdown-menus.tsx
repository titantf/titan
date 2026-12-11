"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { Input } from "@hype/ui/components/input";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { useQuery } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import type { MentionSuggestion } from "./types";

/*
 * The forum hotbar's menus and its mention search. A chunk of its own:
 * markdown-editor.tsx draws stand-in toolbar buttons and mounts each one,
 * open, on its first press (see core/lazy-menu.tsx).
 */

const HEADER_LEVELS = [1, 2, 3, 4, 5, 6] as const;
const COLORS = ["red", "green", "orange", "blue", "dark", "light"] as const;
const MENTION_MIN = 3;

/** A hotbar menu: `trigger` is the toolbar button, `children` its icon. */
function ToolMenu({
	trigger,
	icon,
	children,
}: {
	trigger: ReactElement;
	icon: ReactNode;
	children: ReactNode;
}) {
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger render={trigger}>{icon}</DropdownMenuTrigger>
			<DropdownMenuContent>{children}</DropdownMenuContent>
		</DropdownMenu>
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
		<ToolMenu icon={icon} trigger={trigger}>
			{HEADER_LEVELS.map((n) => (
				<DropdownMenuItem key={n} onClick={() => onPick(n)}>
					Header {n}
				</DropdownMenuItem>
			))}
		</ToolMenu>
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
		<ToolMenu icon={icon} trigger={trigger}>
			{COLORS.map((c) => (
				<DropdownMenuItem
					className="capitalize"
					key={c}
					onClick={() => onPick(c)}
				>
					{c}
				</DropdownMenuItem>
			))}
		</ToolMenu>
	);
}

export function MentionSearch({
	trigger,
	icon,
	onPick,
}: {
	trigger: ReactElement;
	icon: ReactNode;
	onPick: (s: MentionSuggestion) => void;
}) {
	const [open, setOpen] = useState(true);
	const [q, setQ] = useState("");
	const debounced = useDebouncedValue(q.trim(), 250);
	const { data, isError, isFetching } = useQuery({
		enabled: open && debounced.length >= MENTION_MIN,
		queryFn: () =>
			api.get<{ items: MentionSuggestion[] }>("/api/forum/mentions", {
				q: debounced,
			}),
		queryKey: ["forum", "mentions", debounced],
	});
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger render={trigger}>{icon}</PopoverTrigger>
			<PopoverContent align="start" className="w-64 space-y-2 p-2">
				<Input
					aria-label="Search users"
					autoFocus
					onChange={(e) => setQ(e.target.value)}
					placeholder="Search users (3+ characters)"
					value={q}
				/>
				<div className="max-h-56 overflow-y-auto">
					{isError ? (
						<p className="p-2 text-destructive text-xs">
							Couldn't search users. Try again.
						</p>
					) : null}
					{debounced.length >= MENTION_MIN &&
					!isFetching &&
					data?.items.length === 0 ? (
						<p className="p-2 text-muted-foreground text-xs">No users found.</p>
					) : null}
					{data?.items.map((s) => (
						<button
							className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
							key={s.steamId}
							onClick={() => {
								onPick(s);
								setOpen(false);
								setQ("");
							}}
							type="button"
						>
							{s.avatar ? (
								// biome-ignore lint/performance/noImgElement: Steam avatar URLs
								<img
									alt=""
									className="size-5 rounded-full"
									height={20}
									src={s.avatar}
									width={20}
								/>
							) : null}
							<span className="truncate">{s.name}</span>
						</button>
					))}
				</div>
			</PopoverContent>
		</Popover>
	);
}
