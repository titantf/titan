import { isAsked } from "@hype/site/components/servers/challenge-now/challenge-model";
import { useChallenge } from "@hype/site/components/servers/challenge-now/use-challenge";
import { useParty } from "@hype/site/components/servers/party/use-party";
import { isQueued } from "@hype/site/components/servers/queue/queue-model";
import { useServerQueue } from "@hype/site/components/servers/queue/use-queue";
import { useEffect } from "react";

import { call } from "../lib/tauri";

/**
 * In the tray Windows lets the launcher's window go (src-tauri/src/unload.rs),
 * and a page that is gone can't tell titan.tf the player is still here: they
 * would lose their party and their place in the queue. This keeps the window,
 * hidden, for as long as they have one.
 *
 * `alone`: no bar on this page keeps asking (a titan.tf page is open, and what
 * the player joined there is asked for when the window hides).
 */
export function KeepWindow({ alone }: { alone: boolean }) {
	const { data: party, refetch: askParty } = useParty({ poll: alone });
	const { data: queue, refetch: askQueue } = useServerQueue({
		ask: false,
		poll: alone,
	});
	const { data: challenge, refetch: askChallenge } = useChallenge({
		ask: false,
		poll: alone,
	});
	const keep = Boolean(party?.party) || isQueued(queue) || isAsked(challenge);

	useEffect(() => {
		if (!alone) {
			return;
		}
		const ask = () => {
			if (document.visibilityState === "hidden") {
				Promise.all([askParty(), askQueue(), askChallenge()]).catch(
					() => undefined
				);
			}
		};
		document.addEventListener("visibilitychange", ask);
		return () => document.removeEventListener("visibilitychange", ask);
	}, [alone, askChallenge, askParty, askQueue]);

	useEffect(() => {
		if (!keep) {
			return;
		}
		const tell = (on: boolean) =>
			call("keep_window", { keep: on }).catch(() => undefined);
		tell(true);
		return () => {
			tell(false);
		};
	}, [keep]);
	return null;
}
