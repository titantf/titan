"use client";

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
import type { MapsResponse } from "../types";
import { PromptButton } from "./prompt-button";

const MAPS_KEY = ["servers", "admin", "maps"] as const;

/**
 * The newest maps list (legacy addmaps.php): bulk add, delete and a pasted
 * thumbnail URL. Root only. The map database's cover replaces the pasted
 * thumbnail once its routes are live.
 */
export function NewestMaps() {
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
							className="text-sm"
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
				<Card className="gap-0 py-0">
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
									<TableCell className="pl-4 font-medium text-xs">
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
				</Card>
			</ListState>
		</div>
	);
}
