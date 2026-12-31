import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { SceneArt } from "@/components/core/scene-art";
import { PageContainer } from "@/components/site/page-header";

/**
 * What an invite link shows when it leads nowhere (a guild, a party, a
 * player): why, and the list to go on from.
 */
export function LinkEnded({
	children,
	href,
	label,
	title,
}: {
	children: ReactNode;
	href: Route;
	label: string;
	title: string;
}) {
	return (
		<PageContainer className="max-w-xl">
			<div className="overflow-hidden rounded-3xl bg-card text-center">
				<SceneArt file="noticeboard" />
				<div className="px-6 py-8">
					<h1 className="text-balance font-display font-extrabold text-3xl uppercase leading-none">
						{title}
					</h1>
					<p className="mx-auto mt-3 max-w-sm text-balance text-muted-foreground text-sm">
						{children}
					</p>
					<Link className={buttonVariants({ className: "mt-6" })} href={href}>
						{label}
					</Link>
				</div>
			</div>
		</PageContainer>
	);
}
