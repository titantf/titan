import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { ReactNode } from "react";

/** Explainer card for a provably-fair algorithm. */
export function ProvablyFairCard({
	children,
	snippet,
	variables,
}: {
	children: ReactNode;
	snippet: string;
	variables: [string, string][];
}) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>Provably fair</CardTitle>
				<CardDescription>{children}</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				<section
					aria-label="Verification code"
					className="bg-muted/40 focus-visible:ring-ring overflow-x-auto rounded-md border outline-none focus-visible:ring-2"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-reachable
					tabIndex={0}
				>
					<pre className="p-3 font-mono text-xs leading-relaxed">{snippet}</pre>
				</section>
				<dl className="divide-y rounded-md border text-sm">
					{variables.map(([name, description]) => (
						<div className="grid gap-1 p-3 sm:grid-cols-[10rem_1fr]" key={name}>
							<dt className="font-mono text-xs">{name}</dt>
							<dd className="text-muted-foreground">{description}</dd>
						</div>
					))}
				</dl>
			</CardContent>
		</Card>
	);
}

/** Label/value row used on verification panels. */
export function FairRow({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className="grid gap-1 py-2 sm:grid-cols-[10rem_1fr]">
			<dt className="text-muted-foreground text-sm">{label}</dt>
			<dd className="font-mono text-xs break-all">{value}</dd>
		</div>
	);
}
