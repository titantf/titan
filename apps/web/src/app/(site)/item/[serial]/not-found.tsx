import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";

import NotFound from "@/app/not-found";
import { SerialLookup } from "@/components/items/history/serial-lookup";
import { PageContainer } from "@/components/site/page-header";
import { getFeatureSwitches } from "@/lib/feature-switches";

/**
 * `/item/<serial>` for a serial no copy has, or for something that is not a
 * serial. While the API holds item history off every serial lands here, and
 * the site's plain 404 shows instead: no lookup, no way to the drops feed.
 */
export default async function ItemNotFound() {
	if (!(await getFeatureSwitches()).items) {
		return <NotFound />;
	}
	return (
		<PageContainer className="flex min-h-[60svh] flex-col items-center justify-center gap-6 text-center">
			<div className="space-y-2">
				<p className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
					404
				</p>
				<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					No item has this serial
				</h1>
				<p className="mx-auto max-w-prose text-[15px] text-muted-foreground">
					Every copy of an item has its own number, written like #12,045. Check
					the number, or look up another one. Numbers are never reused, so a gap
					in the numbering is normal.
				</p>
			</div>
			<div className="w-full max-w-sm rounded-3xl bg-card p-4 text-left sm:p-6">
				<SerialLookup />
			</div>
			<Link
				className={buttonVariants({ size: "sm", variant: "outline" })}
				href="/drops"
			>
				See recent drops
			</Link>
		</PageContainer>
	);
}
