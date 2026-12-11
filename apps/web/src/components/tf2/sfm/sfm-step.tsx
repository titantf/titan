// One numbered step of the Easy SFM call sheet: a filled panel with its
// number in a Titan blue coin.

import type { ReactNode } from "react";

export function SfmStep({
	children,
	n,
	title,
}: {
	children: ReactNode;
	n: number;
	title: string;
}) {
	return (
		<section className="space-y-3 rounded-2xl bg-muted/50 p-3 sm:p-4">
			<h2 className="flex items-center gap-2.5 font-display font-extrabold text-lg uppercase leading-none">
				<span className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground text-sm">
					{n}
				</span>
				{title}
			</h2>
			{children}
		</section>
	);
}
