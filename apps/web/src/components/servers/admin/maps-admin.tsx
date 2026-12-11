"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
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
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { RelativeTime } from "@/components/site/relative-time";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { ListState } from "../list-state";
import type { MapRequestItem, MapsResponse } from "../types";
import { PanelCard } from "./panel-card";
import { PromptButton } from "./prompt-button";

const MAPS_KEY = ["servers", "admin", "maps"] as const;
const REQ_KEY = ["servers", "admin", "map-requests"] as const;
const STATUSES = ["open", "accepted", "rejected", "done"] as const;

type AdminRequest = MapRequestItem & {
	requester: { name: string; profileId: string } | null;
};

function MapRequests() {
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
		<PanelCard
			contentClassName="px-0"
			header={
				<Select
					onValueChange={(v) => setStatus(String(v ?? "open"))}
					value={status}
				>
					<SelectTrigger aria-label="Filter by status" size="sm">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All</SelectItem>
						{STATUSES.map((s) => (
							<SelectItem key={s} value={s}>
								{s}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			}
			headerClassName="flex flex-row items-center justify-between"
			title="Map requests"
		>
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
								<TableCell className="pl-4 font-mono text-xs">
									{r.mapName}
									{r.link ? (
										<a
											className="text-muted-foreground block truncate underline-offset-4 hover:underline"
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
									{r.requester?.name ?? "-"}
									<div className="text-muted-foreground">
										<RelativeTime date={r.createdAt} />
									</div>
								</TableCell>
								<TableCell className="max-w-80 text-xs whitespace-normal">
									{r.reason}
								</TableCell>
								<TableCell className="pr-4">
									<Select
										onValueChange={(v) =>
											update.mutate({ id: r.id, status: String(v) })
										}
										value={r.status}
									>
										<SelectTrigger aria-label="Request status" size="sm">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{STATUSES.map((s) => (
												<SelectItem key={s} value={s}>
													{s}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</ListState>
		</PanelCard>
	);
}

function NewestMaps() {
	const queryClient = useQueryClient();
	const maps = useQuery({
		queryFn: () => api.get<MapsResponse>("/api/servers/maps", { scope: "all" }),
		queryKey: MAPS_KEY,
	});
	const [text, setText] = useState("");
	const add = useMutation({
		mutationFn: () =>
			api.post<{ inserted: number }>("/api/servers/admin/maps/bulk", { text }),
		onError: (e) => toast.error(e instanceof ApiError ? e.message : "Error"),
		onSuccess: (res) => {
			toast.success(`Added ${res.inserted} map(s)`);
			setText("");
			queryClient.invalidateQueries({ queryKey: MAPS_KEY });
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`/api/servers/admin/maps/${id}`),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: MAPS_KEY }),
	});
	const thumb = useMutation({
		mutationFn: (v: { id: string; thumbnailUrl: string }) =>
			api.patch(`/api/servers/admin/maps/${v.id}`, {
				thumbnailUrl: v.thumbnailUrl,
			}),
		onError: (e) => toast.error(e instanceof ApiError ? e.message : "Error"),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: MAPS_KEY }),
	});
	return (
		<div className="space-y-4">
			<Card>
				<CardHeader>
					<CardTitle className="text-sm">Add newest maps</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<Field>
						<FieldLabel htmlFor="maps-bulk">Map names</FieldLabel>
						<Textarea
							className="font-mono text-xs"
							id="maps-bulk"
							onChange={(e) => setText(e.target.value)}
							placeholder={"mvm_ghost_town\ncp_dustbowl"}
							rows={4}
							value={text}
						/>
						<FieldDescription>One map name per line.</FieldDescription>
					</Field>
					<Button
						disabled={!text.trim() || add.isPending}
						onClick={() => add.mutate()}
					>
						Submit
					</Button>
				</CardContent>
			</Card>
			<ListState
				emptyTitle="No maps yet"
				errorTitle="Couldn't load maps"
				isEmpty={!maps.data?.items.length}
				query={maps}
			>
				<div className="rounded-lg border">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="pl-4">Map</TableHead>
								<TableHead>Added</TableHead>
								<TableHead>Thumbnail</TableHead>
								<TableHead className="pr-4" />
							</TableRow>
						</TableHeader>
						<TableBody>
							{maps.data?.items.map((m) => (
								<TableRow key={m.id}>
									<TableCell className="pl-4 font-mono text-xs">
										{m.map}
									</TableCell>
									<TableCell className="text-muted-foreground text-xs">
										<RelativeTime date={m.addedAt} />
									</TableCell>
									<TableCell>
										{m.thumbnailUrl ? (
											<Badge variant="secondary">set</Badge>
										) : null}
									</TableCell>
									<TableCell className="pr-4 text-right">
										<PromptButton
											initial={m.thumbnailUrl}
											label="Set thumbnail"
											onSubmit={(url) =>
												thumb.mutate({ id: m.id, thumbnailUrl: url })
											}
											placeholder="https://…"
											title={`Thumbnail URL for ${m.map}`}
										>
											<ImageIcon />
										</PromptButton>
										<ConfirmButton
											confirmLabel="Delete"
											destructive
											label="Delete"
											onConfirm={() => remove.mutate(m.id)}
											size="icon-xs"
											title={`Remove ${m.map}?`}
											variant="ghost"
										>
											<Trash2Icon />
										</ConfirmButton>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			</ListState>
		</div>
	);
}

/** Legacy addmaps.php + maps.php ticket review. Bulk map edits need root. */
export function MapsAdmin({ role }: { role: string }) {
	return (
		<div className="space-y-6">
			<MapRequests />
			{hasRole(role, "root") ? <NewestMaps /> : null}
		</div>
	);
}
