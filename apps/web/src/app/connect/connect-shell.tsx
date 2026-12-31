import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";
import type { ReactNode } from "react";

import { AuthHeading, AuthShell } from "@/components/site/auth-shell";

/** A sign-in request that can't go on, and why. */
export function BrokenRequest({ children }: { children: ReactNode }) {
	return (
		<AuthShell>
			<AuthHeading title="This sign-in request does not work">
				{children}
			</AuthHeading>
			<Link className={buttonVariants({ variant: "outline" })} href="/">
				Go to Titan
			</Link>
		</AuthShell>
	);
}
