"use client";

import type { PageResult } from "@hype/contracts/pagination";
import type {
	AdminVoucher,
	VoucherListQuery,
	VoucherState,
} from "@hype/contracts/vouchers-admin";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useSearchText } from "@/components/admin/content/use-search-text";
import { FilterChips, SearchField } from "@/components/admin/kit/controls";
import { pageNumber } from "@/components/admin/kit/filter-memory";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import {
	IN_PLACE,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { CopyButton } from "@/components/core/copy-button";
import { Credits, Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { changeLists } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { toastError } from "../use-api-error";
import { coversText, discountText } from "../voucher-text";
import {
	VOUCHERS_ADMIN_KEY,
	VOUCHERS_ADMIN_PATH,
	VoucherForm,
} from "./voucher-form";

const PAGE_SIZE = 25;

type Show = VoucherListQuery["show"];
const SHOW: readonly { label: string; value: Show }[] = [
	{ label: "All", value: "all" },
	{ label: "Live", value: "live" },
	{ label: "Over", value: "over" },
];

/** In the address, with names of its own: the page has more lists. */
const DEFAULTS = {
	"voucher-page": "1",
	"voucher-q": "",
	"voucher-show": "all",
};

const STATE: Record<
	VoucherState,
	{ label: string; variant: "default" | "destructive" | "secondary" }
> = {
	ended: { label: "Ended by staff", variant: "destructive" },
	expired: { label: "Expired", variant: "secondary" },
	live: { label: "Live", variant: "default" },
	"used-up": { label: "Used up", variant: "secondary" },
};

/** Layout only, never shown: a usual list. */
const SAMPLE_PAGE: PageResult<AdminVoucher> = {
	items: Array.from({ length: 4 }, (_, n) => ({
		code: "VOUCHER",
		createdAt: null,
		expiresAt: "2026-01-01T00:00:00.000Z",
		givenCents: 1000,
		id: `sample-${n}`,
		item: null,
		items: [],
		kind: "percent",
		name: "Voucher",
		state: "live",
		used: 10,
		uses: 100,
		value: 10,
	})),
	limit: PAGE_SIZE,
	page: 1,
	pages: 1,
	total: 4,
};

/** End a voucher for good, with the reason that goes to the staff log. */
function EndButton({ row }: { row: AdminVoucher }) {
	const queryClient = useQueryClient();
	const end = useMutation({
		mutationFn: (reason: string) =>
			api.put<AdminVoucher>(`${VOUCHERS_ADMIN_PATH}/${row.id}/end`, { reason }),
		onError: (e) => toastError(e),
		onSuccess: (saved) => {
			toast.success(`${row.name} has ended`);
			// The row shows the answer, so the window need not wait for the list.
			changeLists<AdminVoucher>(
				queryClient,
				VOUCHERS_ADMIN_KEY,
				({ id }) => id === saved.id,
				() => saved
			);
			queryClient.invalidateQueries({ queryKey: VOUCHERS_ADMIN_KEY });
		},
	});
	return (
		<ReasonDialog
			confirmLabel="End voucher"
			description="Nobody can use it from now on, and it cannot be started again. Purchases already made keep their discount."
			destructive
			onConfirm={(reason) => end.mutateAsync(reason)}
			title={`End ${row.name}?`}
			trigger={<Button busy={end.isPending} size="sm" variant="secondary" />}
		>
			End
		</ReasonDialog>
	);
}

function VoucherRow({ row }: { row: AdminVoucher }) {
	const state = STATE[row.state];
	return (
		<TableRow>
			<StackCell className="font-medium" lead>
				{row.name}
			</StackCell>
			<StackCell label="Code or item">
				{row.code ? (
					<div className="flex items-center gap-1">
						<span className="tracking-wide">{row.code}</span>
						<CopyButton
							label={`Copy code ${row.code}`}
							size="icon-xs"
							value={row.code}
						/>
					</div>
				) : (
					(row.item?.name ?? "")
				)}
			</StackCell>
			<StackCell className="tabular-nums" label="Discount">
				{discountText(row)}
			</StackCell>
			<StackCell className="min-w-48 whitespace-normal" label="Counts for">
				{coversText(row.items)}
			</StackCell>
			<StackCell className="tabular-nums" label="Used">
				<Num value={row.used} />
				{row.uses > 0 ? (
					<>
						{" "}
						of <Num value={row.uses} />
					</>
				) : null}
			</StackCell>
			<StackCell className="tabular-nums" label="Taken off">
				<Credits cents={row.givenCents} />
			</StackCell>
			<StackCell label="Ends">{formatViewerDateTime(row.expiresAt)}</StackCell>
			<StackCell label="State">
				<Badge variant={state.variant}>{state.label}</Badge>
			</StackCell>
			<StackCell className="text-right">
				{row.state === "live" ? <EndButton row={row} /> : null}
			</StackCell>
		</TableRow>
	);
}

/**
 * Shop vouchers for staff (#202): what each one took off, end one (admin),
 * make one (root).
 */
export function VouchersCard({ isRoot }: { isRoot: boolean }) {
	const [address, setAddress] = useUrlFilters(DEFAULTS, IN_PLACE);
	const q = address["voucher-q"];
	const page = pageNumber(address["voucher-page"]);
	const show =
		SHOW.find(({ value }) => value === address["voucher-show"])?.value ?? "all";
	const setPage = (next: number) =>
		setAddress({ "voucher-page": String(next) });
	const [search, setSearch] = useSearchText(q, (next) =>
		setAddress({ "voucher-page": "", "voucher-q": next })
	);

	const vouchers = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<PageResult<AdminVoucher>>(VOUCHERS_ADMIN_PATH, {
				limit: PAGE_SIZE,
				page,
				q: q || undefined,
				show,
			}),
		queryKey: [...VOUCHERS_ADMIN_KEY, show, q, page],
	});

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Shop vouchers</CardTitle>
				<CardDescription>
					A discount on one cart, as a code or as an item. A cart takes one
					voucher, and it is used up only when the purchase succeeds.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				{isRoot ? <VoucherForm /> : null}
				<SearchField
					label="Search vouchers"
					onChange={setSearch}
					placeholder="Name or start of a code"
					value={search}
				/>
				<FilterChips
					label="Which vouchers"
					onChange={(next: Show) =>
						setAddress({ "voucher-page": "", "voucher-show": next })
					}
					options={SHOW}
					value={show}
				/>
				<QueryView
					data={vouchers.data}
					empty={
						<p className="text-muted-foreground text-sm">
							{q || show !== "all"
								? "No voucher matches. Clear the search and show all to see every voucher."
								: "No vouchers yet. Root can add one here."}
						</p>
					}
					error={vouchers.error}
					errorTitle="Couldn't load the vouchers"
					isEmpty={(shown) => shown.items.length === 0}
					label="Loading vouchers"
					loading={vouchers.isPending}
					onRetry={() => vouchers.refetch()}
					sample={SAMPLE_PAGE}
				>
					{(shown) => (
						<>
							<StackTable aria-label="Shop vouchers" stack="5xl">
								<TableHeader>
									<TableRow>
										<TableHead>Name</TableHead>
										<TableHead>Code or item</TableHead>
										<TableHead>Discount</TableHead>
										<TableHead>Counts for</TableHead>
										<TableHead>Used</TableHead>
										<TableHead>Taken off</TableHead>
										<TableHead>Ends</TableHead>
										<TableHead>State</TableHead>
										<TableHead className="text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{shown.items.map((row) => (
										<VoucherRow key={row.id} row={row} />
									))}
								</TableBody>
							</StackTable>
							{shown.pages > 1 ? (
								<div className="flex items-center justify-center gap-2">
									<Button
										disabled={page <= 1}
										onClick={() => setPage(page - 1)}
										size="sm"
										variant="secondary"
									>
										Previous
									</Button>
									<span className="text-muted-foreground text-xs tabular-nums">
										Page {shown.page} of {shown.pages}
									</span>
									<Button
										disabled={page >= shown.pages}
										onClick={() => setPage(page + 1)}
										size="sm"
										variant="secondary"
									>
										Next
									</Button>
								</div>
							) : null}
						</>
					)}
				</QueryView>
			</CardContent>
		</Card>
	);
}
