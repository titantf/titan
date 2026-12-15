import { plainText } from "@hype/contracts/colour-codes";
import "./supply.css";

import type { SupplyOrder } from "@hype/contracts/supply";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";

import { travelled } from "./format";

/**
 * The delivery as a picture: the order's first item rides a track from the
 * moment it was ordered to the moment it arrives. Placed for `now`, then
 * moved by CSS alone (see supply.css); it stands still under reduced motion.
 * Decorative: the row next to it says the same in words.
 */
export function DeliveryTrack({
	order,
	now,
	className,
}: {
	order: SupplyOrder;
	/** Server time in ms the picture is drawn for. */
	now: number;
	className?: string;
}) {
	const moving = order.status === "queued";
	const progress = order.status === "delivered" ? 1 : travelled(order, now);
	const from = Date.parse(order.orderedAt);
	const total = Math.max(1, Date.parse(order.deliverAt) - from);
	const elapsed = Math.min(total, Math.max(0, now - from));
	const timing = moving
		? ({
				"--supply-elapsed": `${Math.round(elapsed)}ms`,
				"--supply-total": `${Math.round(total)}ms`,
			} as CSSProperties)
		: {};
	const [first] = order.items;
	return (
		<div aria-hidden className={cn("relative h-11", className)}>
			<div className="absolute inset-x-5.5 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-tint-strong">
				<div
					className={cn(
						"size-full origin-left",
						order.status === "delivered" ? "bg-success" : "bg-brand",
						moving && "supply-fill"
					)}
					style={{ transform: `scaleX(${progress})`, ...timing }}
				/>
			</div>
			<div className="absolute inset-y-0 right-11 left-0">
				<div
					className={cn("size-full", moving && "supply-crate")}
					style={{ transform: `translateX(${progress * 100}%)`, ...timing }}
				>
					<span
						className="item-frame flex size-11 items-center justify-center bg-background"
						{...itemFrame(first?.quality)}
					>
						<ItemImg
							alt={plainText(first?.name ?? "")}
							className="p-1.5"
							iconClassName="size-5"
							image={first?.image}
							preview={false}
							quality={first?.quality}
							size={44}
						/>
					</span>
				</div>
			</div>
		</div>
	);
}
