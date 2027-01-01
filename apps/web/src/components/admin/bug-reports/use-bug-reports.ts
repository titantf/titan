"use client";

// Data of /admin/bug-reports (#1363): the list's address-bar filters, its
// endless query, one bug report, and the staff writes. The markup lives in
// ./bug-report-list.tsx, ./bug-report-detail.tsx and ./bug-report-editor.tsx.
import type {
	BugReportCreateInput,
	BugReportDetail,
	BugReportListResponse,
	BugReportUpdateInput,
} from "@hype/contracts/bug-reports";
import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";
import {
	type FilterMemory,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { toastError } from "@/components/commerce/use-api-error";
import { nextPageParam, uniqueItems } from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

import {
	BUG_FILTER_DEFAULTS,
	BUG_REPORTS_KEY,
	type BugFilterKey,
	type BugFilters,
	readBugFilters,
} from "./bug-report-text";

const PATH = "/api/support/admin/bug-reports";

export type SetBugFilters = (
	patch: Partial<Record<BugFilterKey, string>>
) => void;

/** The list's filters (checked), their setter, and what is remembered. */
export function useBugFilters(): [BugFilters, SetBugFilters, FilterMemory] {
	const [raw, setFilters, memory] = useUrlFilters(BUG_FILTER_DEFAULTS);
	return [readBugFilters(raw), setFilters, memory];
}

/** Every bug report that matches, a cursor page at a time (#873). */
export function useBugReportList(filters: BugFilters) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: BugReportListResponse) => nextPageParam(last),
		// nextPageParam reads cursor and numbered pages; this list sends cursors.
		initialPageParam: undefined as string | number | undefined,
		// The rows stay while a filter changes, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<BugReportListResponse>(PATH, {
				...filters,
				cursor: pageParam,
				sort: filters.sort === "newest" ? undefined : filters.sort,
			}),
		queryKey: [...BUG_REPORTS_KEY, "list", filters],
	});
	const items = uniqueItems(query.data?.pages, (row) => row.number);
	/** The player of the reporter filter, as the API names them. */
	const reporter = query.data?.pages[0]?.reporter ?? null;
	return { items, query, reporter };
}

const detailKey = (number: number) =>
	[...BUG_REPORTS_KEY, "one", number] as const;

/** One bug report; `initial` is the copy the page loaded on the server. */
export function useBugReport(number: number, initial: BugReportDetail) {
	return useQuery({
		initialData: initial,
		queryFn: () => api.get<BugReportDetail>(`${PATH}/${number}`),
		queryKey: detailKey(number),
	});
}

/**
 * A staff write with an idempotency key per attempt and an error toast; the
 * list refetches after it.
 */
export function useReportWrite<I, O>(
	/** Query key of the section whose list changed. */
	section: readonly string[],
	send: (input: I, key: string) => Promise<O>,
	onDone: (out: O) => void
) {
	const client = useQueryClient();
	const attempt = useAttemptKey();
	return useMutation({
		mutationFn: (input: I) => send(input, attempt.keyFor(input)),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (out) => {
			attempt.reset();
			onDone(out);
			client.invalidateQueries({ queryKey: [...section, "list"] });
			// The counts in the menu and on the home page.
			client.invalidateQueries({ queryKey: STAFF_QUEUES_KEY });
		},
	});
}

export const useCreateBugReport = (
	onDone: (created: { number: number }) => void
) =>
	useReportWrite(
		BUG_REPORTS_KEY,
		(input: BugReportCreateInput, key) =>
			api.post<{ number: number }>(PATH, input, { idempotencyKey: key }),
		onDone
	);

export function useUpdateBugReport(number: number, onDone: () => void) {
	const client = useQueryClient();
	return useReportWrite(
		BUG_REPORTS_KEY,
		(input: BugReportUpdateInput, key) =>
			api.patch<BugReportDetail>(`${PATH}/${number}`, input, {
				idempotencyKey: key,
			}),
		(saved: BugReportDetail) => {
			client.setQueryData(detailKey(number), saved);
			onDone();
		}
	);
}

export const useDeleteBugReport = (number: number, onDone: () => void) =>
	useReportWrite(
		BUG_REPORTS_KEY,
		(_: null, key) =>
			api.delete<{ ok: true }>(`${PATH}/${number}`, undefined, {
				idempotencyKey: key,
			}),
		onDone
	);
