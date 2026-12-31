import { ShieldIcon } from "lucide-react";

import { PlayerLink } from "@/components/social/profile-hover";

/**
 * On a page that belongs to one person and that root opened as root
 * (titantf/titan#5077): whose page it is, and that a change is theirs to
 * answer for. The API server says who that is, see `OwnerAccess`.
 */
export function RootAccessBar({
	owner,
	readOnly = false,
}: {
	owner: { name: string; steamId?: string | null };
	/** Nothing on the page can be changed. */
	readOnly?: boolean;
}) {
	return (
		<aside
			aria-label="Root access"
			className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-tint px-3 py-2 text-sm"
		>
			<span className="inline-flex items-center gap-1.5 font-medium">
				<ShieldIcon aria-hidden className="size-4" />
				Root access
			</span>
			<span className="min-w-0 break-words text-muted-foreground">
				This page belongs to{" "}
				{owner.steamId ? (
					<PlayerLink
						className="font-medium text-foreground hover:underline"
						steamId={owner.steamId}
					>
						{owner.name || owner.steamId}
					</PlayerLink>
				) : (
					<span className="font-medium text-foreground">{owner.name}</span>
				)}
				.{readOnly ? null : " Changes are logged under your name."}
			</span>
		</aside>
	);
}
