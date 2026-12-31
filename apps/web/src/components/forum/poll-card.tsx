import { SnowCap } from "@/components/seasonal/snow-cap";
import { PollBody } from "@/components/social/poll-body";
import type { PollView } from "./types";

/** A thread's poll in a card of its own. */
export function PollCard({
	threadId,
	poll,
	signedIn,
	onFailed,
	onVoted,
}: {
	threadId: string;
	poll: PollView;
	signedIn: boolean;
	/** The vote was refused: the poll may have ended meanwhile. */
	onFailed: () => void;
	onVoted: (poll: PollView) => void;
}) {
	return (
		<section className="relative space-y-3 rounded-2xl bg-card p-4">
			<SnowCap />
			<PollBody
				onFailed={onFailed}
				onVoted={onVoted}
				poll={poll}
				signedIn={signedIn}
				voteUrl={`/api/forum/threads/${threadId}/poll/vote`}
			/>
		</section>
	);
}
