"use client";

import type {
	StaffMapRequest,
	StaffMapRequestList,
} from "@hype/contracts/staff-maps-commands";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { InboxIcon, SearchXIcon } from "lucide-react";
import { useEffect } from "react";
import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";
import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { pageOf } from "@/components/admin/kit/use-url-filters";
import { SimpleSelect } from "@/components/admin/simple-select";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import type { RequestDecision } from "./map-request-dialog";
import { MapRequestDialog } from "./map-request-dialog";
import {
	emptyRequestsCopy,
	REQUEST_SORT_OPTIONS,
	requestSortOf,
	STATUS_LABEL,
	STATUS_ORDER,
	statusOf,
	TYPE_OPTIONS,
	typeOf,
	typeParam,
} from "./map-request-filters";
import type { RequestAction } from "./map-request-row";
import { MapRequestRow } from "./map-request-row";
import {
	LoadError,
	SkeletonRows,
	useDialogTarget,
	useUrlSearch,
} from "./staff-list-parts";

export const MAP_REQUESTS_KEY = ["servers", "admin", "map-requests"] as const;
const LIMIT = 20;

const DONE_TOAST: Record<RequestAction, string> = {
	accepted: "Request accepted",
	done: "Request marked done",
	open: "Request reopened",
	rejected: "Request rejected",
};

interface RequestFilters {
	page: string;
	q: string;
	sort: string;
	status: string;
	type: string;
}

/**
 * The map request queue: status chips with counts, a type filter, search by
 * map name, newest or oldest first, and the decisions.
 */
export function MapRequestsView({
	filters,
	setFilters,
}: {
	filters: RequestFilters;
	setFilters: (patch: Partial<RequestFilters>) => void;
}) {
	const queryClient = useQueryClient();
	const status = statusOf(filters.status);
	const type = typeOf(filters.type);
	const sort = requestSortOf(filters.sort);
	const page = pageOf(filters.page);
	const [search, setSearch] = useUrlSearch(filters.q, (q) => setFilters({ q }));

	const requests = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffMapRequestList>("/api/servers/admin/map-requests", {
				limit: LIMIT,
				page,
				q: filters.q || undefined,
				sort,
				status,
				type: typeParam(type),
			}),
		queryKey: [...MAP_REQUESTS_KEY, { page, q: filters.q, sort, status, type }],
	});

	const decide = useDialogTarget<{
		decision: RequestDecision;
		request: StaffMapRequest;
	}>();
	const reopen = useDialogTarget<StaffMapRequest>();

	const update = useMutation({
		mutationFn: (v: { id: string; note: string; status: RequestAction }) =>
			api.patch<StaffMapRequest>(`/api/servers/admin/map-requests/${v.id}`, {
				note: v.note,
				status: v.status,
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not update the request")),
		onSuccess: (_data, v) => {
			toast.success(DONE_TOAST[v.status]);
			decide.close();
			queryClient.invalidateQueries({ queryKey: MAP_REQUESTS_KEY });
			queryClient.invalidateQueries({ queryKey: STAFF_QUEUES_KEY });
		},
	});

	const onAction = (request: StaffMapRequest, action: RequestAction) => {
		if (action === "open") {
			reopen.show(request);
		} else {
			decide.show({ decision: action, request });
		}
	};

	const { data } = requests;
	const counts = data?.counts;
	// The last request of the last page was decided: step back to a page that exists.
	const lastPage = data && data.page > data.pages ? data.pages : null;
	useEffect(() => {
		if (lastPage !== null) {
			setFilters({ page: String(lastPage) });
		}
	}, [lastPage, setFilters]);
	const empty = emptyRequestsCopy(status, type, filters.q);

	let list = <SkeletonRows className="h-36 rounded-xl" count={4} />;
	if (data && data.items.length > 0) {
		list = (
			<Panel flush>
				<ul aria-label="Map requests">
					{data.items.map((request) => (
						<MapRequestRow
							key={request.id}
							onAction={(action) => onAction(request, action)}
							request={request}
						/>
					))}
				</ul>
			</Panel>
		);
	} else if (data) {
		list = (
			<EmptyState
				hint={empty.hint}
				icon={filters.q ? SearchXIcon : InboxIcon}
				title={empty.title}
			/>
		);
	} else if (requests.error) {
		list = (
			<LoadError
				error={requests.error}
				onRetry={() => requests.refetch()}
				title="Could not load the map requests"
			/>
		);
	}

	return (
		<div className="space-y-4">
			<FilterBar>
				<SearchField
					className="md:max-w-xs"
					label="Search requests by map name"
					onChange={setSearch}
					placeholder="Search by map name"
					value={search}
				/>
				<FilterChips
					label="Request status"
					onChange={(next) => setFilters({ status: next })}
					options={STATUS_ORDER.map((value) => ({
						count: counts?.[value],
						label: value === "all" ? "All" : STATUS_LABEL[value],
						value,
					}))}
					value={status}
				/>
				<SimpleSelect
					aria-label="Request type"
					onChange={(next) => setFilters({ type: next })}
					options={TYPE_OPTIONS}
					value={type}
				/>
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={REQUEST_SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{list}
			{data ? (
				<Pager
					limit={data.limit}
					noun="request"
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			) : null}
			{decide.target ? (
				<MapRequestDialog
					decision={decide.target.decision}
					key={decide.id}
					onConfirm={(note) =>
						decide.target &&
						update.mutate({
							id: decide.target.request.id,
							note,
							status: decide.target.decision,
						})
					}
					onOpenChange={decide.setOpen}
					open={decide.open}
					pending={update.isPending}
					request={decide.target.request}
				/>
			) : null}
			{reopen.target ? (
				<ConfirmDialog
					confirmLabel="Reopen request"
					description="It goes back to the open queue. The earlier decision and its note are cleared, for the player too."
					onConfirm={() =>
						reopen.target &&
						update.mutate({ id: reopen.target.id, note: "", status: "open" })
					}
					onOpenChange={reopen.setOpen}
					open={reopen.open}
					title={`Reopen the request for ${reopen.target.mapName}?`}
				/>
			) : null}
		</div>
	);
}
