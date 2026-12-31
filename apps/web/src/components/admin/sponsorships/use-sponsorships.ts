"use client";

// Data of /admin/sponsorships (#1363): the list's address-bar filters, its
// endless query, one sponsorship, and the staff writes. The markup lives in
// ./sponsorship-list.tsx and ./sponsorship-detail.tsx.
import type {
	SponsorshipCreateInput,
	SponsorshipDetail,
	SponsorshipListResponse,
	SponsorshipUpdateInput,
} from "@hype/contracts/admin-sponsorships";
import {
	SPONSORSHIP_AMOUNT_FILTERS,
	SPONSORSHIP_PERIOD_RE,
	SPONSORSHIP_STATUS_FILTERS,
	type SponsorshipAmountFilter,
	type SponsorshipStatusFilter,
} from "@hype/contracts/sponsorship-text";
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

export const SPONSORSHIPS_KEY = ["admin", "sponsorships"] as const;
const PATH = "/api/admin/sponsorships";

/**
 * Address-bar filters; defaults stay out of the address. The two searches are
 * not remembered (kit/filter-memory.ts), so the server's is `server-q`.
 */
export const SPONSORSHIP_DEFAULTS = {
	amount: "all",
	period: "",
	"server-q": "",
	sponsor: "",
	status: "all",
};

export type SponsorshipPatch = Partial<
	Record<keyof typeof SPONSORSHIP_DEFAULTS, string>
>;

export interface SponsorshipFilters {
	amount: SponsorshipAmountFilter;
	period: string;
	server: string;
	sponsor: string;
	status: SponsorshipStatusFilter;
}

const pick = <T extends string>(value: string, values: readonly T[], or: T) =>
	values.find((v) => v === value) ?? or;

/** The list's filters, their setter, and where they came from. */
export function useSponsorshipFilters(): [
	SponsorshipFilters,
	(patch: SponsorshipPatch) => void,
	FilterMemory,
] {
	const [raw, setFilters, memory] = useUrlFilters(SPONSORSHIP_DEFAULTS);
	const filters: SponsorshipFilters = {
		amount: pick(raw.amount, SPONSORSHIP_AMOUNT_FILTERS, "all"),
		period: SPONSORSHIP_PERIOD_RE.test(raw.period) ? raw.period : "",
		server: raw["server-q"].trim(),
		sponsor: raw.sponsor.trim(),
		status: pick(raw.status, SPONSORSHIP_STATUS_FILTERS, "all"),
	};
	return [filters, setFilters, memory];
}

/** Filters that are on, for "Filters (2)" (the sponsor search is apart). */
export const activeFilters = (f: SponsorshipFilters): number =>
	[f.amount !== "all", f.period, f.server, f.status !== "all"].filter(Boolean)
		.length;

/** Every sponsorship that matches, newest first, a page at a time. */
export function useSponsorshipList(filters: SponsorshipFilters) {
	const query = useInfiniteQuery({
		getNextPageParam: (last: SponsorshipListResponse) => nextPageParam(last),
		// nextPageParam reads cursor and numbered pages; this list sends cursors.
		initialPageParam: undefined as string | number | undefined,
		// The rows stay while a filter changes, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<SponsorshipListResponse>(PATH, {
				amount: filters.amount === "all" ? undefined : filters.amount,
				cursor: pageParam,
				period: filters.period || undefined,
				server: filters.server || undefined,
				sponsor: filters.sponsor || undefined,
				status: filters.status === "all" ? undefined : filters.status,
			}),
		queryKey: [...SPONSORSHIPS_KEY, "list", filters],
	});
	const items = uniqueItems(query.data?.pages, (row) => row.id);
	return { items, query };
}

const detailKey = (id: string) => [...SPONSORSHIPS_KEY, "one", id] as const;

/** What the approve panel shows (../../support/sponsorship-review.tsx). */
export const sponsorshipReviewKey = (ticketNumber: number) =>
	["support", "sponsorship", ticketNumber] as const;

/** One sponsorship; `initial` is the copy the page loaded on the server. */
export function useSponsorship(id: string, initial?: SponsorshipDetail) {
	return useQuery({
		initialData: initial,
		queryFn: () => api.get<SponsorshipDetail>(`${PATH}/${id}`),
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
			client.invalidateQueries({ queryKey: [...SPONSORSHIPS_KEY, "list"] });
		},
	});
}

export const useCreateSponsorship = (
	onDone: (created: SponsorshipDetail) => void
) =>
	useWrite(
		(input: SponsorshipCreateInput, key) =>
			api.post<SponsorshipDetail>(PATH, input, { idempotencyKey: key }),
		onDone
	);

export function useUpdateSponsorship(id: string, onDone: () => void) {
	const client = useQueryClient();
	return useWrite(
		(input: SponsorshipUpdateInput, key) =>
			api.patch<SponsorshipDetail>(`${PATH}/${id}`, input, {
				idempotencyKey: key,
			}),
		(saved: SponsorshipDetail) => {
			client.setQueryData(detailKey(id), saved);
			if (saved.ticketNumber !== null) {
				// Approving starts from the handle the panel shows: never an old one.
				client.invalidateQueries({
					queryKey: sponsorshipReviewKey(saved.ticketNumber),
				});
			}
			onDone();
		}
	);
}

export const useDeleteSponsorship = (id: string, onDone: () => void) =>
	useWrite(
		(input: { reason: string }, key) =>
			api.delete<{ ok: true }>(`${PATH}/${id}`, input, {
				idempotencyKey: key,
			}),
		onDone
	);

/** Refetch the sponsorships (after the review panel approved one). */
export function useRefreshSponsorships() {
	const client = useQueryClient();
	return () => client.invalidateQueries({ queryKey: SPONSORSHIPS_KEY });
}
