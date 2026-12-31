import { BLUEPRINT_SOURCE } from "@hype/contracts/blueprint-items";
import type { CraftItemDef } from "@hype/contracts/blueprints";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { docsUrl } from "@/components/core/docs-link";

/** Where a blueprint the player does not have comes from (#1895). */
export function BlueprintSource({
	className,
	item,
}: {
	className?: string;
	item: CraftItemDef;
}) {
	return (
		<p className={cn("text-muted-foreground text-xs", className)}>
			The blueprint drops {BLUEPRINT_SOURCE}.{" "}
			<Link
				className="font-medium text-foreground underline underline-offset-2"
				href={`/market/${item.itemId}` as Route}
			>
				Find it on the Market
			</Link>
			{" · "}
			<Link
				className="font-medium text-foreground underline underline-offset-2"
				href={docsUrl("economy/inventory#blueprints") as Route}
			>
				How blueprints work
			</Link>
		</p>
	);
}
