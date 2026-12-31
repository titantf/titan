import { activityAbout } from "@/components/stats/activity-about";
import { LOADING_ACTIVITY } from "@/components/stats/board-samples";
import { ActivityTable } from "@/components/stats/leaderboard-tables";
import { ScopedBoardLoading } from "@/components/stats/scoped-board-loading";

export default function ActivityLoading() {
	return (
		<ScopedBoardLoading
			basePath="/leaderboards/activity"
			description={activityAbout()}
			id="activity"
			title="Activity leaderboards"
		>
			<ActivityTable rows={LOADING_ACTIVITY} />
		</ScopedBoardLoading>
	);
}
