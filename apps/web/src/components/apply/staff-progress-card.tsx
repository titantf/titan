import type { Eligibility } from "@hype/contracts/staff-eligibility";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";

import { CheckRow } from "./eligibility-checklist";
import { PROGRESS_POSITION } from "./staff-progress";

/**
 * How close the player is to the staff requirements, on their own profile
 * (#1480): the apply page's checklist without its explanations. Only the
 * player sees it, so the page renders it for nobody else.
 */
export function StaffProgressCard({
	eligibility: e,
}: {
	eligibility: Pick<Eligibility, "checks" | "eligible">;
}) {
	const met = e.checks.filter((c) => c.met).length;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle className="flex items-baseline justify-between gap-2">
					Join the staff team
					<span className="font-mono font-normal text-muted-foreground text-xs tabular-nums">
						{met}/{e.checks.length} met
					</span>
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<p className="text-muted-foreground text-sm">
					{e.eligible
						? "You meet every moderator requirement. Only you see this."
						: "Your progress towards the moderator requirements. Only you see this."}
				</p>
				<ul className="divide-y divide-border/60">
					{e.checks.map((c) => (
						<CheckRow brief check={c} key={c.key} />
					))}
				</ul>
				<Link
					className={buttonVariants({
						className: "w-full",
						size: "sm",
						variant: e.eligible ? "default" : "outline",
					})}
					href={
						(e.eligible
							? `/apply?position=${PROGRESS_POSITION}`
							: "/apply") as Route
					}
				>
					{e.eligible ? "Apply for moderator" : "See the staff roles"}
				</Link>
			</CardContent>
		</Card>
	);
}
