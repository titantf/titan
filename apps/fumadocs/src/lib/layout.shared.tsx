import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { ArrowUpRight, LifeBuoy, Terminal } from "lucide-react";

import { appName, siteHref } from "./shared";

function Wordmark() {
	return (
		<span className="flex items-center gap-2 font-semibold tracking-tight">
			<span
				aria-hidden
				className="grid size-6 place-items-center rounded-md bg-fd-foreground font-bold font-mono text-[11px] text-fd-background"
			>
				T
			</span>
			<span>{appName}</span>
		</span>
	);
}

export function baseOptions(): BaseLayoutProps {
	return {
		links: [
			{
				external: true,
				icon: <ArrowUpRight />,
				text: "titan.tf",
				url: siteHref("/"),
			},
			{
				external: true,
				icon: <Terminal />,
				text: "Commands",
				url: siteHref("/commands"),
			},
			{
				external: true,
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
