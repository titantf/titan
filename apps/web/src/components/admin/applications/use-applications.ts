"use client";

// Data of /admin/applications (#1363): the list's address-bar filters, its
// endless query, one application, and the staff writes. The markup lives in
// ./application-list.tsx, ./application-detail.tsx and ./application-editor.tsx.
import type {
	ApplicationCreateInput,
	ApplicationDetail,
	ApplicationListResponse,
	ApplicationUpdateInput,
} from "@hype/contracts/admin-applications";
import {
	APPLICATION_DATE_FILTERS,
	APPLICATION_ELIGIBILITY_FILTERS,
	APPLICATION_ROLE_FILTERS,
	APPLICATION_STATUS_FILTERS,
	type ApplicationDateFilter,
	type ApplicationEligibilityFilter,
	type ApplicationRoleFilter,
	type ApplicationStatusFilter,
} from "@hype/contracts/application-text";
import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";

import {
	type FilterMemory,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { toastError } from "@/components/commerce/use-api-error";
import { nextPageParam, uniqueItems } from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

export const APPLICATIONS_KEY = ["admin", "applications"] as const;
const PATH = "/api/admin/applications";

/** Address-bar filters; defaults stay out of the address. */
const DEFAULTS = {
	applicant: "",
	date: "all",
	eligibility: "all",
	role: "all",
	status: "all",
};

export interface ApplicationFilters {
	applicant: string;
	date: ApplicationDateFilter;
	eligibility: ApplicationEligibilityFilter;
	role: ApplicationRoleFilter;
	status: ApplicationStatusFilter;
}

export type SetApplicationFilters = (
	patch: Partial<Record<keyof ApplicationFilters, string>>
) => void;

const pick = <T extends string>(value: string, values: readonly T[], or: T) =>
	values.find((v) => v === value) ?? or;

/** The list's filters, their setter, and what this browser remembers. */
export function useApplicationFilters(): [
	ApplicationFilters,
	SetApplicationFilters,
	FilterMemory,
] {
	const [raw, setFilters, memory] = useUrlFilters(DEFAULTS);
	const filters: ApplicationFilters = {
		applicant: raw.applicant.trim(),
		date: pick(raw.date, APPLICATION_DATE_FILTERS, "all"),
		eligibility: pick(raw.eligibility, APPLICATION_ELIGIBILITY_FILTERS, "all"),
		role: pick(raw.role, APPLICATION_ROLE_FILTERS, "all"),
		status: pick(raw.status, APPLICATION_STATUS_FILTERS, "all"),
	};
	return [filters, setFilters, memory];
}

/** Filters that are on, for "Filters (2)" (the applicant search is apart). */
export const activeFilters = (f: ApplicationFilters): number =>
	[f.date, f.eligibility, f.role, f.status].filter((v) => v !== "all").length;

const orUndefined = (value: string) => (value === "all" ? undefined : value);

/** Every application that matches, newest first, a page at a time. */
export function useApplicationList(filters: ApplicationFilters) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: ApplicationListResponse) => nextPageParam(last),
		// nextPageParam reads cursor and numbered pages; this list sends cursors.
		initialPageParam: undefined as string | number | undefined,
		// The rows stay while a filter changes, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<ApplicationListResponse>(PATH, {
				applicant: filters.applicant || undefined,
				cursor: pageParam,
				date: orUndefined(filters.date),
				eligibility: orUndefined(filters.eligibility),
				role: orUndefined(filters.role),
				status: orUndefined(filters.status),
			}),
		queryKey: [...APPLICATIONS_KEY, "list", filters],
	});
	const items = uniqueItems(query.data?.pages, (row) => row.id);
	return { items, query };
}

const detailKey = (id: string) => [...APPLICATIONS_KEY, "one", id] as const;

/** One application; `initial` is the copy the page loaded on the server. */
export function useApplication(id: string, initial: ApplicationDetail) {
	return useQuery({
		initialData: initial,
		queryFn: () => api.get<ApplicationDetail>(`${PATH}/${id}`),
		queryKey: detailKey(id),
	});
}

/**
 * A staff write with an idempotency key per attempt and an error toast; the
 * list refetches after it.
 */
function useWrite<I, O>(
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
			client.invalidateQueries({ queryKey: [...APPLICATIONS_KEY, "list"] });
		},
	});
}

export const useCreateApplication = (
	onDone: (created: ApplicationDetail) => void
) =>
	useWrite(
		(input: ApplicationCreateInput, key) =>
			api.post<ApplicationDetail>(PATH, input, { idempotencyKey: key }),
		onDone
	);

export function useUpdateApplication(id: string, onDone: () => void) {
	const client = useQueryClient();
	return useWrite(
		(input: ApplicationUpdateInput, key) =>
			api.patch<ApplicationDetail>(`${PATH}/${id}`, input, {
				idempotencyKey: key,
			}),
		(saved: ApplicationDetail) => {
			client.setQueryData(detailKey(id), saved);
			// The card designer panel says accepted or not: it follows the status.
			client.invalidateQueries({ queryKey: ["support", "card-designer"] });
			onDone();
		}
	);
}

export const useDeleteApplication = (id: string, onDone: () => void) =>
	useWrite(
		(input: { reason: string }, key) =>
			api.delete<{ ok: true }>(`${PATH}/${id}`, input, {
				idempotencyKey: key,
			}),
		onDone
	);
