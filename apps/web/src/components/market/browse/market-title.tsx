"use client";

import type { ReactNode } from "react";

import { PageHeader } from "@/components/site/page-header";
import { useT } from "@/i18n/provider";

import { MarketTabs } from "./market-tabs";

/** The Market's title and what it is for. */
export function MarketTitle({
	actions,
	className,
}: {
	actions?: ReactNode;
	className?: string;
}) {
	const t = useT();
	return (
		<PageHeader
			actions={actions}
			className={className}
			description={t(
				"Buy from other players, sell what you do not use, or trade item for item."
			)}
			title={t("Market")}
		/>
	);
}

/**
 * The top of the Market while its lists are read: the tabs, the place of the
 * tape and the title are known at once, so they show with the page's first
 * paint. Under the skeleton they waited for the end of the page, a second
 * longer on a slow phone (#2835).
 */
export function MarketLoadingTop() {
	return (
		<>
			<MarketTabs />
			<div aria-hidden="true" className="mb-4 h-10 rounded-full bg-card" />
			<MarketTitle className="pb-4" />
		</>
	);
}
