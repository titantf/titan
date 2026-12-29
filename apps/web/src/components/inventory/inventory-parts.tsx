"use client";

// The words and the small parts of an inventory page (inventory-browser.tsx).
import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { formatNumber } from "@/lib/format";

import type { InventoryPage, InventoryRow } from "./types";

/** "120 items · 3 in games" under the title. */
function inventoryCount(head: InventoryPage | undefined, t: Translate): string {
	if (!head) {
		return t("Browse and manage your inventory.");
	}
	const count = formatNumber(head.summary.total);
	const one = head.summary.total === 1;
	if (!head.owner.isOwner) {
		return one ? t("{count} item", { count }) : t("{count} items", { count });
	}
	const held = formatNumber(head.summary.held);
	return one
		? t("{count} item · {held} in games", { count, held })
		: t("{count} items · {held} in games", { count, held });
}

/** The line above the grid: the type or the search, and how many. */
export function resultText(
	categoryName: string,
	search: string,
	total: number | undefined,
	grouped: boolean,
	t: Translate
): string {
	const label = search
		? t('Results: "{search}" in {category}', { category: categoryName, search })
		: categoryName;
	if (total === undefined) {
		return label;
	}
	const count = formatNumber(total);
	if (!grouped) {
		return `${label} · ${count}`;
	}
	const kinds =
		total === 1
			? t("{count} different item", { count })
			: t("{count} different items", { count });
	return `${label} · ${kinds}`;
}

function inventoryTitle(
	owner: InventoryPage["owner"] | undefined,
	t: Translate
): string {
	if (!owner) {
		return t("Inventory");
	}
	return owner.isOwner
		? t("My Inventory")
		: t("{name}'s Inventory", { name: owner.name });
}

/** The page around the list, or only its top line on a profile (#3638). */
export function InventoryFrame({
	actions,
	children,
	head,
	inProfile,
}: {
	actions: ReactNode;
	children: ReactNode;
	head: InventoryPage | undefined;
	inProfile: boolean;
}) {
	const t = useT();
	const count = inventoryCount(head, t);
	return inProfile ? (
		<div>
			<div className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-2">
				{/* Until it is read, nothing: it may be another player's. */}
				<p className="text-muted-foreground text-sm">{head ? count : null}</p>
				{actions}
			</div>
			{children}
		</div>
	) : (
		<PageContainer>
			<PageHeader
				actions={actions}
				description={count}
				title={inventoryTitle(head?.owner, t)}
			/>
			{children}
		</PageContainer>
	);
}

/** Only one item is listed (`?item=`, #1619): which one, and back to all. */
export function OneItemChip({
	first,
	onClear,
	wanted,
}: {
	first: InventoryRow | undefined;
	onClear: () => void;
	wanted: string;
}) {
	const t = useT();
	return wanted ? (
		<Button
			aria-label={t("Show every item again")}
			className="h-7 rounded-full px-2.5 text-xs"
			onClick={onClear}
			size="sm"
			variant="secondary"
		>
			{first
				? t("Only {item}", { item: plainText(first.name) })
				: t("Only one item")}
			<XIcon aria-hidden className="size-3.5" />
		</Button>
	) : null;
}
