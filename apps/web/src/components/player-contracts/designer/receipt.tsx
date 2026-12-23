// The designer's receipt: reward x completions = pool, + fee, = total and the
// balance after. A line that breaks a rule turns to the warning tone and
// says why in plain words.
import { cn } from "@hype/ui/lib/utils";
import { TriangleAlertIcon } from "lucide-react";

import type { ReceiptLine } from "./draft";

const STRONG = new Set(["Pool (escrow)", "Total"]);

export function Receipt({ lines }: { lines: ReceiptLine[] }) {
	return (
		<section aria-label="Cost" className="rounded-xl bg-card p-4">
			<h2 className="mb-2 font-semibold text-sm">What you pay</h2>
			<dl className="space-y-1">
				{lines.map((line) => (
					<div
						className={cn(
							"rounded-md px-2 py-1.5",
							line.problem && "bg-warning/15",
							STRONG.has(line.label) && !line.problem && "bg-muted/60"
						)}
						key={line.label}
					>
						<div className="flex items-baseline justify-between gap-3 text-sm">
							<dt
								className={cn(
									"text-muted-foreground",
									STRONG.has(line.label) && "font-medium text-foreground"
								)}
							>
								{line.label}
							</dt>
							<dd
								className={cn(
									"tabular-nums",
									STRONG.has(line.label) && "font-semibold",
									line.problem && "text-warning"
								)}
							>
								{line.value}
							</dd>
						</div>
						{line.problem ? (
							<p className="mt-0.5 flex items-center gap-1 text-warning text-xs">
								<TriangleAlertIcon className="size-3 shrink-0" />
								{line.problem}
							</p>
						) : null}
					</div>
				))}
			</dl>
			<p className="mt-3 text-muted-foreground text-xs">
				The pool and the items from your inventory are held and pay each
				completion. What is left when the contract ends comes back to you. The
				listing fee is not refunded.
			</p>
		</section>
	);
}

/** Phone: the total and balance after, kept in view at the bottom. */
export function ReceiptBar({ lines }: { lines: ReceiptLine[] }) {
	const total = lines.find((l) => l.label === "Total");
	const after = lines.find((l) => l.label === "Balance after");
	const problem = lines.find((l) => l.problem)?.problem ?? null;
	return (
		<div
			className={cn(
				"sticky bottom-20 z-10 rounded-xl px-4 py-2.5 text-sm shadow-lg lg:hidden",
				problem ? "bg-warning/90 text-background" : "bg-card"
			)}
			data-bottom-bar=""
		>
			<div className="flex items-center justify-between gap-3">
				<span>
					Total <strong className="tabular-nums">{total?.value}</strong>
				</span>
				<span className="text-xs">
					Balance after <strong className="tabular-nums">{after?.value}</strong>
				</span>
			</div>
			{problem ? <p className="mt-0.5 text-xs">{problem}</p> : null}
		</div>
	);
}
