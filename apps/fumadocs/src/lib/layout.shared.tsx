import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { House, LifeBuoy, Terminal } from "lucide-react";

import { TitanMark } from "@/components/titan-mark";
import { siteHref } from "./shared";

/**
 * The docs' name, set like a site page title: heavy wide capitals. The logo
 * shows beside it on phones only; from `md` up the site rail carries it.
 */
function Wordmark() {
	return (
		<span className="flex items-center gap-2">
			<TitanMark className="h-7 w-auto shrink-0 md:hidden" />
			<span className="font-display font-extrabold text-[1.35rem] uppercase leading-none">
				Docs
			</span>
		</span>
	);
}

/**
 * Links back to the main site. They are ours, so they open in this same tab
 * (fumadocs treats any full address as outside unless told otherwise).
 */
export function baseOptions(): BaseLayoutProps {
	return {
		links: [
			{
				external: false,
				icon: <House />,
				text: "Back to Titan",
				url: siteHref("/"),
			},
			{
				external: false,
				icon: <Terminal />,
				text: "Commands",
				url: siteHref("/commands"),
			},
			{
				external: false,
				icon: <LifeBuoy />,
				text: "Support",
				url: siteHref("/support"),
			},
		],
		nav: {
			title: <Wordmark />,
			url: "/",
		},
	};
}
