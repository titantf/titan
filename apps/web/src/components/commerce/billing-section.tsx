import type { ReactNode } from "react";

/** One titled block of /billing; without children it says `empty`. */
export function BillingSection({
	title,
	empty,
	children,
}: {
	title: string;
	empty: string;
	children: ReactNode;
}) {
	return (
		<section className="space-y-2">
			<h2 className="font-semibold">{title}</h2>
			<div className="rounded-lg bg-tint">
				{children ?? (
					<p className="p-3 text-muted-foreground text-sm">{empty}</p>
				)}
			</div>
		</section>
	);
}
