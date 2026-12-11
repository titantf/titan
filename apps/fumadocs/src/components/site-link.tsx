import type { ComponentProps } from "react";

import { siteHref } from "@/lib/shared";

type SiteLinkProps = Omit<ComponentProps<"a">, "href"> & {
	/** Path on the main titan.tf site, e.g. `/commands`. */
	href: string;
};

/** Link to a page on the main titan.tf web app (`NEXT_PUBLIC_SITE_URL`). */
export function SiteLink({ href, children, ...props }: SiteLinkProps) {
	return (
		<a href={siteHref(href)} {...props}>
			{children ?? href}
		</a>
	);
}
