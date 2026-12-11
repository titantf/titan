"use client";

import { Button } from "@hype/ui/components/button";
import { ChevronDownIcon } from "lucide-react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import type { ChannelFilter } from "./channel-filters";
import { CHANNEL_FILTERS } from "./channel-filters";

const labelOf = (filter: ChannelFilter) =>
	CHANNEL_FILTERS.find((f) => f.id === filter)?.label ?? "All";

/* The menu loads on the pill's first press. */
const loadDropdown = () => import("./channel-filter-dropdown");
const ChannelFilterDropdown = lazy(() =>
	loadDropdown().then((m) => ({ default: m.ChannelFilterDropdown }))
);
const preloadDropdown = preloadChunk(loadDropdown);

/** X's "All v" pill: All, Has players, Empty, each with its count. */
export function ChannelFilterMenu({
	value,
	counts,
	onChange,
}: {
	value: ChannelFilter;
	counts: Record<ChannelFilter, number>;
	onChange: (filter: ChannelFilter) => void;
}) {
	const trigger = (
		<Button
			aria-label={`Show: ${labelOf(value)}`}
			className="h-9 rounded-full px-3.5 font-bold text-[15px]"
			variant="outline"
		/>
	);
	const label = (
		<>
			{labelOf(value)}
			<ChevronDownIcon aria-hidden="true" />
		</>
	);
	return (
		<LazyMenu
			popup={
				<ChannelFilterDropdown
					counts={counts}
					label={label}
					onChange={onChange}
					trigger={trigger}
					value={value}
				/>
			}
			preload={preloadDropdown}
			trigger={trigger}
		>
			{label}
		</LazyMenu>
	);
}
