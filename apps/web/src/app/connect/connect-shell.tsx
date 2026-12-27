import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/site/logo";

/** The frame of the Login with Titan pages: the logo and one card. */
export function ConnectShell({ children }: { children: ReactNode }) {
	return (
		<main className="flex min-h-svh flex-col items-center justify-center gap-6 px-4 py-6 md:py-10">
			<Link
				aria-label="Titan home"
				className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href="/"
			>
				<Logo className="text-[4rem]" />
			</Link>
			<div className="w-full max-w-sm space-y-4 rounded-xl bg-tint p-6">
				{children}
			</div>
		</main>
	);
}

/** A sign-in request that can't go on, and why. */
export function BrokenRequest({ children }: { children: ReactNode }) {
	return (
		<ConnectShell>
			<h1 className="font-semibold text-lg tracking-tight">
				This sign-in request does not work
			</h1>
			<p className="text-muted-foreground text-sm">{children}</p>
			<Link className={buttonVariants({ variant: "outline" })} href="/">
				Go to Titan
			</Link>
		</ConnectShell>
	);
}
