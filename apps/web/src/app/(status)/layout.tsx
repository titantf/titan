import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/site/logo";

/**
 * Minimal layout for full-page status screens (banned, maintenance,
 * onboarding): the Titan lockup linking home, as in the site's sidebar.
 */
export default function StatusLayout({ children }: { children: ReactNode }) {
	return (
		<div className="min-h-svh">
			<header className="flex h-12 items-center px-4">
				<Link aria-label="Titan home" className="rounded-sm" href="/">
					<Logo className="text-[2rem]" />
				</Link>
			</header>
			<main>{children}</main>
		</div>
	);
}
