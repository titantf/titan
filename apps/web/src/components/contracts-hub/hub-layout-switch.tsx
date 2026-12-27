"use client";

import { HUB_LAYOUTS } from "@hype/contracts/contracts-hub-view";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import {
	GalleryHorizontalEndIcon,
	LayoutGridIcon,
	ListIcon,
	type LucideIcon,
} from "lucide-react";

import type { HubLayout } from "./types";

const LAYOUTS: Record<HubLayout, { Icon: LucideIcon; label: string }> = {
	grid: { Icon: LayoutGridIcon, label: "Cards" },
	list: { Icon: ListIcon, label: "List" },
	stack: { Icon: GalleryHorizontalEndIcon, label: "Stack" },
};

const OPTIONS = HUB_LAYOUTS.map((value) => ({
	label: LAYOUTS[value].label,
	value,
}));

/**
 * Cards, stack or list (#990): three buttons on a computer or tablet, a
 * drawer from the bottom on a phone. It only changes how the contracts are
 * drawn; the filters, the sort and the place on the page stay.
 */
export function HubLayoutSwitch({
	layout,
	onLayout,
	className,
}: {
	layout: HubLayout;
	onLayout: (layout: HubLayout) => void;
	className?: string;
}) {
	return (
		<div className={cn("min-w-0", className)}>
			<div className="md:hidden">
				<OptionSelect<HubLayout>
					aria-label="View"
					onValueChange={onLayout}
					options={OPTIONS}
					value={layout}
				/>
			</div>
			{/* biome-ignore lint/a11y/useSemanticElements: a fieldset will not lay its buttons out as one bar */}
			<div
				aria-label="View"
				className="flex h-8 items-center gap-0.5 rounded-lg bg-tint p-0.5 max-md:hidden"
				role="group"
			>
				{HUB_LAYOUTS.map((value) => {
					const { Icon, label } = LAYOUTS[value];
					return (
						<button
							aria-label={`${label} view`}
							aria-pressed={layout === value}
							className="flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground aria-pressed:text-background"
							key={value}
							onClick={() => onLayout(value)}
							title={`${label} view`}
							type="button"
						>
							<Icon aria-hidden="true" className="size-4" />
						</button>
					);
				})}
			</div>
		</div>
	);
}
