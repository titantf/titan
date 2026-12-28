import { Button } from "@hype/ui/components/button";
import { InboxIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useT } from "@/i18n/provider";

import { WidgetThumb } from "./widget-card";

/** What a widget reads: a TanStack Query result has it all. */
interface WidgetQuery {
	data?: unknown;
	isFetching?: boolean;
	refetch: () => unknown;
}

/**
 * Nothing to show yet, and no answer yet either. A query without data is
 * "pending" again on every new try, also after a failed one: a widget that
 * waits on `isPending` swaps its "Try again" for a skeleton each time.
 */
export const firstLoad = (query: {
	data?: unknown;
	isFetched: boolean;
}): boolean => query.data === undefined && !query.isFetched;

/** Reads again what has nothing to show; what did load stays as it is. */
export function retryFailed(queries: readonly WidgetQuery[]) {
	for (const query of queries) {
		if (query.data === undefined) {
			query.refetch();
		}
	}
}

/**
 * A widget whose data did not load: `WidgetEmpty` with a way to try again, so
 * a failed read never looks like "nothing here". Below `xl` the widgets are in
 * the panel drawer, where the button is a finger high.
 */
export function WidgetFailed({
	children,
	icon = InboxIcon,
	queries,
}: {
	children: ReactNode;
	icon?: LucideIcon;
	/** What the widget reads; the ones without data are read again. */
	queries: readonly WidgetQuery[];
}) {
	const t = useT();
	return (
		<div className="flex items-center gap-3" role="status">
			<WidgetThumb icon={icon} />
			<p className="min-w-0 flex-1 text-muted-foreground text-sm">{children}</p>
			<Button
				busy={queries.some((q) => q.data === undefined && q.isFetching)}
				className="rounded-full max-xl:h-11 max-xl:px-4"
				onClick={() => retryFailed(queries)}
				size="sm"
				variant="outline"
			>
				{t("Try again")}
			</Button>
		</div>
	);
}
