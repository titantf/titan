"use client";

// What is inside a present you wrapped yourself (#1778): the row in its window
// and its preview card. The marks on its tile are in inside-mark.tsx, so a page
// with tiles does not load the facts of a copy.
import { plainText } from "@hype/contracts/colour-codes";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { copyFacts } from "@/components/inventory/copy-facts";
import { ItemFullName } from "@/components/inventory/item-full-name";
import { LazyPetStatBars } from "@/components/pets/pet-stat-bars-lazy";
import { qualityTextColor } from "@/lib/name-color";
import { itemHref } from "./history/item-href";
import { InsidePicture } from "./inside-mark";
import type { SiteItem } from "./preview/preview-from";

/** The full name, with its level, serial, effect, paint and wear under it. */
export function InsideRow({
	item,
	inCard = false,
}: {
	/** In the preview card, which is dark in both themes. */
	inCard?: boolean;
	item: SiteItem;
}) {
	const name = plainText(item.name);
	const facts = copyFacts(item).filter((fact) => fact !== name);
	const muted = cn("text-xs", inCard ? "opacity-75" : "text-muted-foreground");
	const type = item.type ? itemTypeName(item.type) : null;
	return (
		<div
			className={cn(
				"flex items-center gap-3 rounded-md p-3 text-left",
				inCard ? "item-tip-extra bg-white/10" : "bg-tint"
			)}
		>
			<InsidePicture className="size-14 shrink-0" item={item} />
			<div className="min-w-0 flex-1 text-sm">
				<p className={muted}>Inside, only you can see this</p>
				<p
					className="break-words font-semibold"
					style={{ color: qualityTextColor(item.quality) }}
				>
					{item.serial ? (
						<Link
							className="hover:underline focus-visible:underline"
							href={itemHref(item.serial)}
						>
							<ItemFullName item={item} />
						</Link>
					) : (
						<ItemFullName item={item} />
					)}
				</p>
				<p className={muted}>{[type, ...facts].filter(Boolean).join(" · ")}</p>
				<LazyPetStatBars
					className={cn("mt-1 max-w-56", inCard && "dark")}
					stats={item.pet?.stats}
				/>
			</div>
		</div>
	);
}
