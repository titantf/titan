import Link from "next/link";
import type { ReactNode } from "react";

/** Minimal layout for full-page status screens (banned, maintenance, onboarding). */
export default function StatusLayout({ children }: { children: ReactNode }) {
	return (
		<div className="min-h-svh">
			<header className="flex h-12 items-center px-4">
				<Link
					className="flex items-center gap-2 font-semibold tracking-tight"
					href="/"
				>
					<span className="flex size-6 items-center justify-center rounded-sm bg-foreground font-mono text-background text-xs">
						H
					</span>
					hype
				</Link>
			</header>
			<main>{children}</main>
		</div>
	);
}
