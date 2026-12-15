import type { CSSProperties } from "react";

import { FOLLOW_LINKS } from "@/lib/api-down-copy";

const [DISCORD, STEAM] = FOLLOW_LINKS;

/**
 * "Updates on Discord and the Steam group.": where to follow along while the
 * site is closed (the maintenance page and the API-down screens), with the
 * real addresses (lib/api-down-copy.ts `FOLLOW_LINKS`), same as the proxy's
 * plain-HTML status page.
 */
export function FollowLine({
	className,
	style,
}: {
	className?: string;
	/** For the root error boundary, which has no site styles. */
	style?: CSSProperties;
}) {
	return (
		<p className={className} data-follow-line="" style={style}>
			Updates on <FollowLink link={DISCORD} /> and the{" "}
			<FollowLink link={STEAM} />.
		</p>
	);
}

function FollowLink({ link }: { link: (typeof FOLLOW_LINKS)[number] }) {
	return (
		<a
			className="text-foreground underline underline-offset-4 hover:no-underline"
			href={link.href}
			rel="noopener"
			target="_blank"
		>
			{link.label}
		</a>
	);
}
