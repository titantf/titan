import type { Eligibility } from "@hype/contracts/staff-eligibility";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import Link from "next/link";

import { APPLY_PAGE, APPLY_PAGES } from "@/config/apply-pages";

import { CheckRow, ChecksStepper } from "./eligibility-checklist";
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
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Join the staff team</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<p className="text-muted-foreground text-sm">
					{e.eligible
						? "You meet every moderator requirement. Only you see this."
						: "Your progress towards the moderator requirements. Only you see this."}
				</p>
				<ChecksStepper checks={e.checks} />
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
						e.eligible ? APPLY_PAGES[PROGRESS_POSITION].path : APPLY_PAGE.path
					}
				>
					{e.eligible ? "Apply for moderator" : "See the staff roles"}
				</Link>
			</CardContent>
		</Card>
	);
}
