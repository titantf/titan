import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { LockIcon, PackageIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { SITE_SHELF_HREF } from "@/components/commerce/shop-filters";
import { PageContainer } from "@/components/site/page-header";
import { HiddenTab } from "@/components/social/hidden-tab";
import { useT } from "@/i18n/provider";
import type { ApiError } from "@/lib/api-client";

/** A grid with nothing in it: why, and the way back to every item. */
export function NoItems({
	looks,
	narrowed,
	onEverything,
	search,
}: {
	/** The list of site looks: the Shop sells them. */
	looks: boolean;
	/** A search or a filter besides the type is on. */
	narrowed: boolean;
	/** Clears the type, the search and the filters; null when none is on. */
	onEverything: (() => void) | null;
	search: string;
}) {
	const t = useT();
	const toShop = looks && !narrowed;
	// Nothing to clear: no type is picked either, the inventory is empty.
	let title = onEverything
		? t("No items found of this item type.")
		: t("No items right now.");
	if (search) {
		title = t('No items match "{search}".', { search });
	} else if (narrowed) {
		title = t("No items match these filters.");
	}
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
			</EmptyHeader>
			{toShop || onEverything ? (
				<EmptyContent className="flex-row flex-wrap justify-center">
					{toShop ? (
						<Button
							className="max-md:h-11"
							nativeButton={false}
							render={<Link href={SITE_SHELF_HREF as Route} />}
							variant="outline"
						>
							{t("Browse them in the Shop")}
						</Button>
					) : null}
					{onEverything ? (
						<Button
							className="max-md:h-11"
							onClick={onEverything}
							variant="outline"
						>
							{t("Show every item again")}
						</Button>
					) : null}
				</EmptyContent>
			) : null}
		</Empty>
	);
}

/** Somebody's inventory that is private, or is not there. */
export function InventoryUnavailable({
	error,
	inProfile,
}: {
	error: ApiError;
	/** On a profile the tab says it in one line (#3638). */
	inProfile: boolean;
}) {
	const t = useT();
	if (inProfile) {
		return <HiddenTab message={error.message} />;
	}
	const isPrivate = error.status === 403;
	return (
		<PageContainer>
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						{isPrivate ? <LockIcon /> : <PackageIcon />}
					</EmptyMedia>
					<EmptyTitle>
						{isPrivate
							? t("This inventory is private")
							: t("This inventory does not exist")}
					</EmptyTitle>
					<EmptyDescription>{error.message}</EmptyDescription>
				</EmptyHeader>
				<Button
					nativeButton={false}
					render={<Link href="/inventory/search" />}
					variant="outline"
				>
					{t("Search inventories")}
				</Button>
			</Empty>
		</PageContainer>
	);
}
