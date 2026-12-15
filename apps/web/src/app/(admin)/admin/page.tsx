import { hasRole } from "@hype/auth/role-rank";
import type { AdminOverview } from "@hype/contracts/admin";
import type { Metadata } from "next";
import { ActivityPanel } from "@/components/admin/activity-panel";
import {
	PanelTitle,
	StaffPage,
	StatTile,
} from "@/components/admin/kit/surface";
import { QueueTiles } from "@/components/admin/queue-tiles";
import { requireAdminRole } from "@/components/admin/require-role";
import { Num } from "@/components/core/num";
import { apiGetForPage } from "@/lib/api";

export const metadata: Metadata = { title: "Activity" };

/** Staff console home: what is waiting, then what staff did (legacy admin.php). */
export default async function AdminHomePage() {
	const me = await requireAdminRole("mod");
	const overview = await apiGetForPage<AdminOverview>("/api/admin/overview");
	const isRoot = hasRole(me.user.role, "root");
	return (
		<StaffPage
			description="What is waiting for staff, and what staff did. All times in the console are UTC."
			title="Activity"
		>
			<section className="space-y-3">
				<PanelTitle title="Waiting for staff" />
				<QueueTiles />
			</section>
			<section className="space-y-3">
				<PanelTitle
					hint={
						isRoot
							? "Review staff actions and ask for a follow up."
							: "Your logged actions and the follow ups asked of you."
					}
					title="Staff actions"
				/>
				<div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
					<StatTile
						hint="Follow ups you still have to write"
						label="For you"
						tone={overview.myActionRequired > 0 ? "attention" : "plain"}
						value={<Num value={overview.myActionRequired} />}
					/>
					{isRoot ? (
						<StatTile
							hint="Follow ups sent in, last 7 days"
							label="To review"
							tone={overview.pendingReview > 0 ? "attention" : "plain"}
							value={<Num value={overview.pendingReview} />}
						/>
					) : null}
					<StatTile
						hint="All staff, last 7 days"
						label="Logged actions"
						value={<Num value={overview.logsThisWeek} />}
					/>
					<StatTile
						hint="Moderators, admins and owners"
						label="Team"
						value={<Num value={overview.staff} />}
					/>
					<StatTile
						hint="Banned right now"
						label="Banned players"
						value={<Num value={overview.banned} />}
					/>
				</div>
				<ActivityPanel isRoot={isRoot} />
			</section>
		</StaffPage>
	);
}
