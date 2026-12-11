// The app's one live stream (`GET /api/live`): hints refresh the queries of
// lib/live-topics.ts, so focused screens poll only as a fallback. Started and
// paused by `useLiveStream` (hooks/use-live.ts), read by `useLiveRefresh`.
import { createLiveConnection } from "@hype/contracts/live-connection";
import { createHintDispatcher } from "@hype/contracts/live-hints";
import { Platform } from "react-native";

import { apiUrl, clientSessionHeaders } from "@/lib/api";
import type { LiveTarget } from "@/lib/live-topics";
import {
	liveTargetKey,
	liveTopics,
	matchesLiveTarget,
} from "@/lib/live-topics";
import { createXhrTransport } from "@/lib/live-xhr";
import { queryClient } from "@/lib/query-client";

const refresh = (targets: LiveTarget[]) => {
	queryClient
		.invalidateQueries({
			predicate: (query) =>
				targets.some((target) => matchesLiveTarget(query.queryKey, target)),
		})
		.catch(() => undefined);
};

const hints = createHintDispatcher({
	apply: refresh,
	table: liveTopics,
	targetKey: liveTargetKey,
});

export const liveConnection = createLiveConnection({
	onHints: hints.hints,
	onResync: hints.all,
	transport: createXhrTransport({
		createXhr: () => new XMLHttpRequest(),
		headers: clientSessionHeaders,
		url: apiUrl("/api/live"),
		withCredentials: Platform.OS === "web",
	}),
});
