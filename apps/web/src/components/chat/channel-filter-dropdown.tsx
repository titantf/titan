"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import type { ReactElement, ReactNode } from "react";

import { formatNumber } from "@/lib/format";
import type { ChannelFilter } from "./channel-filters";
import { CHANNEL_FILTERS } from "./channel-filters";

/**
 * The channel filter's menu. A chunk of its own: channel-filter-menu.tsx
 * draws the pill and mounts this, open, on its first press (see
 * core/lazy-menu.tsx).
 */
export function ChannelFilterDropdown({
	value,
	counts,
	onChange,
	trigger,
	label,
}: {
	value: ChannelFilter;
	counts: Record<ChannelFilter, number>;
	onChange: (filter: ChannelFilter) => void;
	trigger: ReactElement;
	/** The pill's content (the current filter and a chevron). */
	label: ReactNode;
}) {
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger render={trigger}>{label}</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
				<DropdownMenuRadioGroup
					onValueChange={(next) => onChange(next as ChannelFilter)}
					value={value}
				>
					{CHANNEL_FILTERS.map((filter) => (
						<DropdownMenuRadioItem
							className="rounded-lg py-2 pl-2.5 text-[15px]"
							key={filter.id}
							value={filter.id}
						>
							<span className="flex-1">{filter.label}</span>
							<span className="text-muted-foreground tabular-nums">
								{formatNumber(counts[filter.id])}
							</span>
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
