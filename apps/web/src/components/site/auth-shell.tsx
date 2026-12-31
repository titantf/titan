import Link from "next/link";
import type { ReactNode } from "react";

import { SceneArt } from "@/components/core/scene-art";
import { Logo } from "@/components/site/logo";

/**
 * The frame of every page that stands on its own before the site opens:
 * sign-in, the link from the email, the age question and Login with Titan.
 * The logo and one card under a community picture, centred in the window; on a short screen the card
 * still clears the top by the site's page top (24px on a phone, 40px from
 * `md`).
 */
export function AuthShell({ children }: { children: ReactNode }) {
	return (
		<main className="flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-6 md:py-10">
			<Link
				aria-label="Titan home"
				className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href="/"
			>
				<Logo className="text-[4rem]" />
			</Link>
			<div className="w-full max-w-sm overflow-hidden rounded-xl bg-tint">
				<SceneArt file="veterans" />
				<div className="space-y-4 p-6">{children}</div>
			</div>
		</main>
	);
}

/** The heading of such a page and the line under it. */
export function AuthHeading({
	children,
	title,
}: {
	children: ReactNode;
	title: string;
}) {
	return (
		<div className="space-y-1">
			<h1 className="font-semibold text-lg tracking-tight">{title}</h1>
			<p className="text-muted-foreground text-sm">{children}</p>
		</div>
	);
}
