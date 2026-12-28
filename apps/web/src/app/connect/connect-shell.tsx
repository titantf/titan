import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";
import type { ReactNode } from "react";

import { AuthShell } from "@/components/site/auth-shell";

/** A sign-in request that can't go on, and why. */
export function BrokenRequest({ children }: { children: ReactNode }) {
	return (
		<AuthShell>
			<h1 className="font-semibold text-lg tracking-tight">
				This sign-in request does not work
			</h1>
			<p className="text-muted-foreground text-sm">{children}</p>
			<Link className={buttonVariants({ variant: "outline" })} href="/">
				Go to Titan
			</Link>
		</AuthShell>
	);
}
