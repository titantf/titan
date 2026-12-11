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
		<section className="bg-muted/50 space-y-3 rounded-2xl p-3 sm:p-4">
			<h2 className="font-display flex items-center gap-2.5 text-lg leading-none font-extrabold uppercase">
				<span className="bg-primary text-primary-foreground grid size-7 place-items-center rounded-full text-sm">
					{n}
				</span>
				{title}
			</h2>
			{children}
		</section>
	);
}
