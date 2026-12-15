"use client";

import { ItemImg, itemFrame } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { Panel } from "./panel";
import type { CraftRecord } from "./types";

/** "Your last crafts": what came out, from which blueprint, at what cost. */
export function CraftHistory({ history }: { history: CraftRecord[] }) {
	return (
		<Panel
			aside={history.length > 0 ? `last ${history.length}` : undefined}
			id="bp-history"
			title="Your last crafts"
		>
			{history.length === 0 ? (
				<p className="px-4 py-6 text-muted-foreground text-sm">
					Nothing crafted yet. Your crafts show up here.
				</p>
			) : (
				<ul className="py-1.5">
					{history.map((craft) => (
						<li className="flex items-center gap-3 px-4 py-2.5" key={craft.id}>
							<span
								className="item-frame flex size-10 shrink-0 items-center justify-center p-1"
								{...itemFrame(craft.result.quality)}
							>
								<ItemImg
									alt=""
									image={craft.result.image}
									preview={fromBasic(craft.result)}
									quality={craft.result.quality}
									size={40}
								/>
							</span>
							<span className="min-w-0 flex-1">
								<span className="block truncate font-medium text-sm">
									{craft.quantity > 1 ? `${craft.quantity} × ` : ""}
									{craft.result.quality} {craft.result.name}
								</span>
								<span className="block truncate text-muted-foreground text-xs">
									{craft.blueprintName}
								</span>
							</span>
							<span className="shrink-0 text-right text-muted-foreground text-xs">
								<RelativeTime
									className="block"
									date={craft.craftedAt}
									withTitle
								/>
								<span className="block tabular-nums">
									{countLabel(craft.destroyed.length, "item")} used
								</span>
							</span>
						</li>
					))}
				</ul>
			)}
		</Panel>
	);
}
