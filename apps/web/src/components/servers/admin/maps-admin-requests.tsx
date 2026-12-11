"use client";

import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { ListState } from "../list-state";
import type { MapRequestItem } from "../types";

const REQ_KEY = ["servers", "admin", "map-requests"] as const;
const STATUSES = ["open", "accepted", "rejected", "done"] as const;

type AdminRequest = MapRequestItem & {
	requester: { name: string; profileId: string } | null;
};

function StatusSelect({
	label,
	onChange,
	value,
	withAll = false,
}: {
	label: string;
	onChange: (value: string) => void;
	value: string;
	withAll?: boolean;
}) {
	return (
		<Select
			onValueChange={(v) => {
				if (v !== null && v !== undefined) {
					onChange(String(v));
				}
			}}
			value={value}
		>
			<SelectTrigger aria-label={label} size="sm">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{withAll ? <SelectItem value="all">All</SelectItem> : null}
				{STATUSES.map((s) => (
					<SelectItem key={s} value={s}>
						{s}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/** Players' map requests (legacy maps.php tickets): read and set a status. */
export function MapRequests() {
	const queryClient = useQueryClient();
	const [status, setStatus] = useState<string>("open");
	const requests = useQuery({
		queryFn: () =>
			api.get<{ items: AdminRequest[] }>("/api/servers/admin/map-requests", {
				limit: 100,
				status: status === "all" ? undefined : status,
			}),
		queryKey: [...REQ_KEY, status],
	});
	const update = useMutation({
		mutationFn: (v: { id: string; status: string }) =>
			api.patch(`/api/servers/admin/map-requests/${v.id}`, {
				note: "",
				status: v.status,
			}),
		onError: () => toast.error("Could not update the request"),
		onSuccess: () => {
			toast.success("Request updated");
			queryClient.invalidateQueries({ queryKey: REQ_KEY });
		},
	});
	return (
		<Card className="gap-0 py-0">
			<CardHeader className="flex flex-row items-center justify-between py-3">
				<CardTitle className="text-sm">Map requests</CardTitle>
				<StatusSelect
					label="Filter by status"
					onChange={setStatus}
					value={status}
					withAll
				/>
			</CardHeader>
			<CardContent className="px-0">
				<ListState
					emptyTitle="No requests"
					errorTitle="Couldn't load map requests"
					isEmpty={!requests.data?.items.length}
					query={requests}
				>
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="pl-4">Map</TableHead>
								<TableHead>Type</TableHead>
								<TableHead>Requester</TableHead>
								<TableHead>Reason</TableHead>
								<TableHead className="pr-4">Status</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{requests.data?.items.map((r) => (
								<TableRow key={r.id}>
									<TableCell className="pl-4 text-xs font-medium">
										{r.mapName}
										{r.link ? (
											<a
												className="text-muted-foreground block max-w-64 truncate font-normal underline-offset-4 hover:underline"
												href={r.link}
												rel="noopener noreferrer nofollow"
												target="_blank"
											>
												{r.link}
											</a>
										) : null}
									</TableCell>
									<TableCell className="text-xs">{r.type}</TableCell>
									<TableCell className="text-xs">
										{r.requester?.name ?? "Unknown player"}
										<div className="text-muted-foreground">
											<RelativeTime date={r.createdAt} />
										</div>
									</TableCell>
									<TableCell className="max-w-80 text-xs whitespace-normal">
										{r.reason}
									</TableCell>
									<TableCell className="pr-4">
										<StatusSelect
											label="Request status"
											onChange={(v) => update.mutate({ id: r.id, status: v })}
											value={r.status}
										/>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</ListState>
			</CardContent>
		</Card>
	);
}
