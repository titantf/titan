import { ChallengeBar } from "@hype/site/components/servers/challenge-now/challenge-bar";
import { PartyBar } from "@hype/site/components/servers/party/party-bar";
import { QueueBar } from "@hype/site/components/servers/queue/queue-bar";
import { QueryClientProvider } from "@tanstack/react-query";

import { siteQueries } from "../site/queries";

import { KeepWindow } from "./keep-window";

import "../site/site.css";

/**
 * The website's bars (#2202) under a page of the launcher: the player's party
 * with its window, their place in the queue and a server that is ready. They
 * draw nothing while there is none (site.css, `.site-bars`).
 *
 * `bars`: a titan.tf page in the window has the website's own.
 */
export function PartyBars({ bars, unread }: { bars: boolean; unread: number }) {
	return (
		<QueryClientProvider client={siteQueries}>
			<KeepWindow alone={!bars} />
			{bars ? (
				<div className="site-bars">
					<QueueBar />
					<ChallengeBar />
					<PartyBar unread={unread} />
				</div>
			) : null}
		</QueryClientProvider>
	);
}
