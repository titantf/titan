import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { SerialLookupLazy } from "@/components/items/history/serial-lookup-lazy";
import { PageContainer } from "@/components/site/page-header";
import { missingTitle } from "@/lib/seo";

const TITLE = "No item has this serial";

export const metadata: Metadata = { title: missingTitle(TITLE) };

/**
 * `/item/<serial>` for a serial no copy has, or for something that is not a
 * serial.
 */
export default function ItemNotFound() {
	return (
		<PageContainer className="flex min-h-[60svh] flex-col items-center justify-center gap-6 text-center">
			<div className="space-y-2">
				<p className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
					404
				</p>
				<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					{TITLE}
				</h1>
				<p className="mx-auto max-w-prose text-[15px] text-muted-foreground">
					Every copy of an item has its own number, written like #12,045. Check
					the number, or look up another one. Numbers are never reused, so a gap
					in the numbering is normal.
				</p>
			</div>
			<div className="w-full max-w-sm rounded-3xl bg-card p-4 text-left sm:p-6">
				<SerialLookupLazy />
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
