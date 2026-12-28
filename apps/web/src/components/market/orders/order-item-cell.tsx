"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { qualityName } from "@hype/contracts/quality-name";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { NAME_WRAP } from "@/components/items/item-name";
import { ItemTile } from "@/components/items/item-tile";
import type { MarketItem } from "@/components/market/types";
import { useT } from "@/i18n/provider";

/**
 * The item of a row in My orders: picture, whole name and a note under it.
 * The name takes a second line, and on a phone the row's figures go under it
 * before it gets narrower than `basis-44`.
 */
export function OrderItemCell({
	item,
	note,
}: {
	item: MarketItem | null;
	note: ReactNode;
}) {
	const t = useT();
	const name = item
		? qualityName(item.quality, plainText(item.name))
		: t("Unknown item");
	return (
		<div className="flex min-w-0 flex-1 basis-44 items-center gap-3">
			<ItemTile item={item} size={44} />
			<div className="min-w-0">
				{item ? (
					<Link
						className={cn(
							NAME_WRAP,
							"block font-medium text-sm hover:underline"
						)}
						href={`/market/${item.id}` as Route}
						prefetch={false}
					>
						{name}
					</Link>
				) : (
					<p className="font-medium text-sm">{name}</p>
				)}
				<p className="text-muted-foreground text-xs">{note}</p>
			</div>
		</div>
	);
}
