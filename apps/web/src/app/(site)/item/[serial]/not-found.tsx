import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";

import { StatusScreen } from "@/components/core/status-screen";
import { SerialLookupLazy } from "@/components/items/history/serial-lookup-lazy";
import { missingTitle } from "@/lib/seo";

const TITLE = "No item has this serial";

export const metadata: Metadata = { title: missingTitle(TITLE) };

/**
 * `/item/<serial>` for a serial no copy has, or for something that is not a
 * serial.
 */
export default function ItemNotFound() {
	return (
		<StatusScreen
			art="kitchen"
			code="404"
			content={
				<div className="mx-auto max-w-sm rounded-3xl bg-card p-4 sm:p-6">
					<SerialLookupLazy />
				</div>
			}
			description="Every copy of an item has its own number, written like #12,045. Check the number, or look up another one. Numbers are never reused, so a gap in the numbering is normal."
			title={TITLE}
		>
			<Link
				className={buttonVariants({ size: "sm", variant: "outline" })}
				href="/drops"
			>
				See recent drops
			</Link>
		</StatusScreen>
	);
}
