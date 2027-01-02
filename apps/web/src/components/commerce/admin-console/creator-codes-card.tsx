"use client";

import type { AdminCreatorCode } from "@hype/contracts/creator-codes";
import type { PageResult } from "@hype/contracts/pagination";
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
import { useState } from "react";
import { useSearchText } from "@/components/admin/content/use-search-text";
import { SearchField } from "@/components/admin/kit/controls";
import { pageNumber } from "@/components/admin/kit/filter-memory";
import { Person } from "@/components/admin/kit/person";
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

import { toastError } from "../use-api-error";
import {
	CREATOR_CODES_KEY,
	CREATOR_CODES_PATH,
	CreatorCodeEditDialog,
	CreatorCodeForm,
} from "./creator-code-form";

const PAGE_SIZE = 25;

/** In the address, with names of its own: the page has more lists. */
const DEFAULTS = { "creator-page": "1", "creator-q": "" };

/** Layout only, never shown: a usual list. */
const SAMPLE_PAGE: PageResult<AdminCreatorCode> = {
	items: Array.from({ length: 4 }, (_, n) => ({
		code: "CREATOR",
		createdAt: null,
		creator: { avatar: "", id: "", name: "Creator", steamId: "" },
		disabledAt: null,
		earnedCents: 1000,
		id: `sample-${n}`,
		monthCents: 1000,
		monthMaxCents: 1000,
		percent: 1,
		sales: 10,
		supporters: 10,
		waitingCents: 1000,
	})),
	limit: PAGE_SIZE,
	page: 1,
	pages: 1,
	total: 4,
};

/** Switch a code off or on, with the reason that goes to the staff log. */
function ToggleButton({ row }: { row: AdminCreatorCode }) {
	const queryClient = useQueryClient();
	const off = row.disabledAt !== null;
	const toggle = useMutation({
		mutationFn: (reason: string) =>
			api.put<AdminCreatorCode>(`${CREATOR_CODES_PATH}/${row.id}/disabled`, {
				disabled: !off,
				reason,
			}),
		onError: (e) => toastError(e),
		onSuccess: (saved) => {
			toast.success(`${row.code} is switched ${off ? "on" : "off"}`);
			// The row shows the answer, so the window need not wait for the list.
			changeLists<AdminCreatorCode>(
				queryClient,
				CREATOR_CODES_KEY,
				({ id }) => id === saved.id,
				() => saved
			);
			queryClient.invalidateQueries({ queryKey: CREATOR_CODES_KEY });
		},
	});
	return (
		<ReasonDialog
			confirmLabel={off ? "Enable code" : "Disable code"}
			description={
				off
					? `New sales count for ${row.code} again, and sales that wait are paid with the next payout.`
					: `New sales do not count for ${row.code} and nothing is paid until it is enabled again.`
			}
			destructive={!off}
			onConfirm={(reason) => toggle.mutateAsync(reason)}
			title={off ? `Enable ${row.code}?` : `Disable ${row.code}?`}
			trigger={<Button busy={toggle.isPending} size="sm" variant="outline" />}
		>
			{off ? "Enable" : "Disable"}
		</ReasonDialog>
	);
}

function CodeRow({
	isRoot,
	onEdit,
	row,
}: {
	isRoot: boolean;
	onEdit: () => void;
	row: AdminCreatorCode;
}) {
	return (
		<TableRow>
			<StackCell lead>
				<div className="flex items-center gap-1">
					<span className="font-medium tracking-wide">{row.code}</span>
					<CopyButton
						label={`Copy code ${row.code}`}
						size="icon-xs"
						value={row.code}
					/>
					{row.disabledAt ? (
						<Badge variant="destructive">Disabled</Badge>
					) : null}
				</div>
			</StackCell>
			<StackCell label="Creator">
				<Person
					avatar={row.creator.avatar}
					id={row.creator.id}
					name={row.creator.name || row.creator.steamId}
					size="sm"
					steamId={row.creator.steamId || null}
				/>
			</StackCell>
			<StackCell className="tabular-nums" label="Percent">
				{row.percent}%
			</StackCell>
			<StackCell className="tabular-nums" label="Supporters">
				<Num value={row.supporters} />
			</StackCell>
			<StackCell className="tabular-nums" label="Sales">
				<Num value={row.sales} />
			</StackCell>
			<StackCell className="tabular-nums" label="Paid this month">
				<Credits cents={row.monthCents} /> of{" "}
				<Credits cents={row.monthMaxCents} />
			</StackCell>
			<StackCell className="tabular-nums" label="Next payout">
				<Credits cents={row.waitingCents} />
			</StackCell>
			<StackCell className="tabular-nums" label="Paid in all">
				<Credits cents={row.earnedCents} />
			</StackCell>
			<StackCell>
				<div className="flex justify-end gap-1.5">
					<ToggleButton row={row} />
					{isRoot ? (
						<Button onClick={onEdit} size="sm" variant="outline">
							Edit
						</Button>
					) : null}
				</div>
			</StackCell>
		</TableRow>
	);
}

/**
 * Creator codes for staff (#538): who has one, what it sold and paid, switch
 * off and on (admin), add and edit (root).
 */
export function CreatorCodesCard({ isRoot }: { isRoot: boolean }) {
	const [address, setAddress] = useUrlFilters(DEFAULTS, IN_PLACE);
	const q = address["creator-q"];
	const page = pageNumber(address["creator-page"]);
	const setPage = (next: number) =>
		setAddress({ "creator-page": String(next) });
	const [search, setSearch] = useSearchText(q, (next) =>
		setAddress({ "creator-page": "", "creator-q": next })
	);
	const [editing, setEditing] = useState<AdminCreatorCode | null>(null);

	const codes = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<PageResult<AdminCreatorCode>>(CREATOR_CODES_PATH, {
				limit: PAGE_SIZE,
				page,
				q: q || undefined,
			}),
		queryKey: [...CREATOR_CODES_KEY, q, page],
	});

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Creator codes</CardTitle>
				<CardDescription>
					Players enter a creator's code on the Promotions page and buy as
					usual. The creator gets a part of each sale in credits, once a day.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3">
				{isRoot ? <CreatorCodeForm /> : null}
				<SearchField
					label="Search creator codes"
					onChange={setSearch}
					placeholder="Search by the start of a code"
					value={search}
				/>
				<QueryView
					data={codes.data}
					empty={
						<p className="text-muted-foreground text-sm">
							{q
								? "No code matches. Clear the search to see them all."
								: "No creator codes yet. Root can add one here."}
						</p>
					}
					error={codes.error}
					errorTitle="Couldn't load creator codes"
					isEmpty={(shown) => shown.items.length === 0}
					label="Loading creator codes"
					loading={codes.isPending}
					onRetry={() => codes.refetch()}
					sample={SAMPLE_PAGE}
				>
					{(shown) => (
						<>
							<StackTable aria-label="Creator codes" stack="5xl">
								<TableHeader>
									<TableRow>
										<TableHead>Code</TableHead>
										<TableHead>Creator</TableHead>
										<TableHead>Percent</TableHead>
										<TableHead>Supporters</TableHead>
										<TableHead>Sales</TableHead>
										<TableHead>Paid this month</TableHead>
										<TableHead>Next payout</TableHead>
										<TableHead>Paid in all</TableHead>
										<TableHead className="text-right">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{shown.items.map((row) => (
										<CodeRow
											isRoot={isRoot}
											key={row.id}
											onEdit={() => setEditing(row)}
											row={row}
										/>
									))}
								</TableBody>
							</StackTable>
							{shown.pages > 1 ? (
								<div className="flex items-center justify-center gap-2">
									<Button
										disabled={page <= 1}
										onClick={() => setPage(page - 1)}
										size="sm"
										variant="outline"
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
										variant="outline"
									>
										Next
									</Button>
								</div>
							) : null}
						</>
					)}
				</QueryView>
			</CardContent>
			<CreatorCodeEditDialog code={editing} onClose={() => setEditing(null)} />
		</Card>
	);
}
