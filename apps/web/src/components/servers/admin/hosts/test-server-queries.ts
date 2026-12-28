"use client";

import {
	isTestSetupBusy,
	type TestServer,
	type TestServerList,
} from "@hype/contracts/staff-test-servers";
import { queryOptions, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

export const TEST_SERVERS_API = "/api/servers/admin/test-servers";

const KEY = ["servers", "admin", "hosts", "test-servers"] as const;
const POLL_MS = 60_000;
/** While one is being made, set up, woken or deleted. */
const BUSY_POLL_MS = 10_000;
const SETTLED = new Set(["active", "hibernated"]);

const isMoving = ({ setup, status }: TestServer): boolean =>
	!SETTLED.has(status) || (setup !== null && isTestSetupBusy(setup.state));

export const testServersQuery = queryOptions({
	queryFn: () => api.get<TestServerList>(TEST_SERVERS_API),
	queryKey: KEY,
	refetchInterval: livePoll<TestServerList>((data) =>
		data?.items.some(isMoving) ? BUSY_POLL_MS : POLL_MS
	),
	retry: false,
});

export function useRefreshTestServers() {
	const queryClient = useQueryClient();
	return () => queryClient.invalidateQueries({ queryKey: KEY });
}
