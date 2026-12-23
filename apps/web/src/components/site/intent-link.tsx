"use client";

import { linkTargetProps } from "@hype/contracts/own-site";
import Link from "next/link";
import { type ComponentProps, useState } from "react";

/**
 * A link of the app shell (rail, drawer, bottom tabs, balances) that
 * prefetches its page on intent only: pointing at it, focusing it or the
 * first touch. Next's default prefetched every link in view, which made each
 * page load 24 (signed out) to 40 (signed in) route requests for pages
 * nobody had asked for. The pattern is next/link's own (docs: Link,
 * "Prefetching on hover"): `prefetch={false}` until the intent, then the
 * default, which prefetches at once because the link is in view.
 * A menu may hold an address elsewhere (Discord): that opens a new tab.
 */
export function IntentLink({
	onFocus,
	onMouseEnter,
	onTouchStart,
	...props
}: Omit<ComponentProps<typeof Link>, "prefetch">) {
	const [intent, setIntent] = useState(false);
	return (
		<Link
			{...(typeof props.href === "string" ? linkTargetProps(props.href) : {})}
			{...props}
			onFocus={(event) => {
				setIntent(true);
				onFocus?.(event);
			}}
			onMouseEnter={(event) => {
				setIntent(true);
				onMouseEnter?.(event);
			}}
			onTouchStart={(event) => {
				setIntent(true);
				onTouchStart?.(event);
			}}
			prefetch={intent ? null : false}
		/>
	);
}
