// Who posted a trade or wrote a comment: their picture and name, linking to
// their titan.tf profile.

import type { Trader } from "@hype/contracts/tf2-trading";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { profileHref, UserAvatar } from "@/components/core/user-chip";

export function TraderChip({
	className,
	trader,
}: {
	className?: string;
	trader: Trader;
}) {
	return (
		<Link
			className={cn(
				"inline-flex min-w-0 items-center gap-2 font-medium text-sm hover:underline",
				className
			)}
			href={profileHref(trader.steamId)}
			prefetch={false}
		>
			<UserAvatar
				user={{
					avatar: trader.image ?? "",
					name: trader.name,
					steamId: trader.steamId,
				}}
			/>
			<span className="truncate">{trader.name || trader.steamId}</span>
		</Link>
	);
}
