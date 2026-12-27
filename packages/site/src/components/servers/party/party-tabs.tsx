"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { unreadLabel } from "./party-chat-model";

export interface PartyTab<Id extends string> {
	id: Id;
	label: string;
	/** After the label, such as "4/6". */
	note?: string;
	/** New messages, in the brand colour; 0 shows nothing. */
	unread?: number;
}

/** The parts of the party where there is no room for all of them at once. */
export function PartyTabs<Id extends string>({
	children,
	className,
	controls,
	onTab,
	tab,
	tabs,
}: {
	/** At the right end. */
	children?: ReactNode;
	className?: string;
	/** The id of the part a tab shows. */
	controls: (id: Id) => string;
	onTab: (id: Id) => void;
	tab: Id;
	tabs: readonly PartyTab<Id>[];
}) {
	return (
		<div
			aria-label="Your party"
			className={cn("flex shrink-0 items-center gap-1", className)}
			role="tablist"
		>
			{tabs.map(({ id, label, note, unread = 0 }) => (
				<button
					aria-controls={controls(id)}
					aria-selected={tab === id}
					className="flex h-8 items-center gap-1.5 rounded-full px-3 font-medium text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-tint aria-selected:text-foreground"
					key={id}
					onClick={() => onTab(id)}
					role="tab"
					type="button"
				>
					{label}
					{note ? <span className="text-xs tabular-nums">{note}</span> : null}
					{unread > 0 ? (
						<span className="min-w-5 rounded-full bg-brand px-1.5 py-0.5 text-center font-semibold text-brand-foreground text-xs tabular-nums leading-none">
							{unreadLabel(unread)}
							<span className="sr-only"> new</span>
						</span>
					) : null}
				</button>
			))}
			{children}
		</div>
	);
}
