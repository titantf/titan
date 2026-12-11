"use client";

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
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import { useState } from "react";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { MapRequestItem } from "./types";

const TYPES = ["Map Addition", "Map Update", "Map Removal"] as const;
const MINE_KEY = ["servers", "map-requests", "mine"] as const;

function MyRequests() {
	const { data, error, refetch } = useQuery({
		queryFn: () =>
			api.get<{ items: MapRequestItem[] }>("/api/servers/maps/requests/mine"),
		queryKey: MINE_KEY,
	});
	if (error) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load your requests"
			/>
		);
	}
	// Optional section: hidden while loading and when there are no requests.
	if (!data || data.items.length === 0) {
		return null;
	}
	return (
		<div className="space-y-2">
			<h3 className="text-sm font-medium">Your requests</h3>
			<ul className="space-y-1.5 text-sm">
				{data.items.map((r) => (
					<li className="bg-muted/60 space-y-1 rounded-lg p-3" key={r.id}>
						<div className="flex items-center justify-between gap-2">
							<span className="truncate text-xs font-medium">{r.mapName}</span>
							<Badge variant={r.status === "open" ? "outline" : "secondary"}>
								{r.status}
							</Badge>
						</div>
						<p className="text-muted-foreground text-xs">
							{r.type} · <RelativeTime date={r.createdAt} />
						</p>
						{r.reviewNote ? (
							<p className="text-muted-foreground text-xs">“{r.reviewNote}”</p>
						) : null}
					</li>
				))}
			</ul>
		</div>
	);
}

/** Legacy maps.php "Map Request" panel (creates a request for staff review). */
export function MapRequestForm() {
	const { data: me, isPending } = useMe();
	const queryClient = useQueryClient();
	const [type, setType] = useState<string>("");
	const [mapName, setMapName] = useState("");
	const [link, setLink] = useState("");
	const [reason, setReason] = useState("");
	const form = useFormErrors();

	const mutation = useMutation({
		mutationFn: () =>
			api.post("/api/servers/maps/requests", { link, mapName, reason, type }),
		onError: (error) => {
			if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
				toast.error("Check the request: the server refused one of its fields.");
			} else if (error instanceof ApiError && error.status === 429) {
				toast.error("You have sent too many requests. Try again later.");
			} else {
				toast.error("An error has occurred. Please try again later.");
			}
		},
		onSuccess: () => {
			toast.success("Your map request has been submitted.");
			setType("");
			setMapName("");
			setLink("");
			setReason("");
			queryClient.invalidateQueries({ queryKey: MINE_KEY });
		},
	});

	return (
		<Card>
			<CardHeader>
				<CardTitle>Map request</CardTitle>
				<CardDescription>
					Ask us to add, update or remove a map on our servers.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-6">
				{me ? (
					<form
						noValidate
						onSubmit={form.onSubmit(
							() => mutation.mutate(),
							() => ({
								"map-name": mapName.trim() ? null : "This field is required.",
								"map-reason": reason.trim() ? null : "This field is required.",
								"map-type": type ? null : "Choose a request type.",
							})
						)}
					>
						<FieldGroup>
							<Field>
								<FieldLabel htmlFor="map-type">Request type</FieldLabel>
								<Select
									onValueChange={(v) => {
										setType(String(v ?? ""));
										form.clear("map-type");
									}}
									value={type}
								>
									<SelectTrigger
										className="w-full"
										id="map-type"
										{...form.invalid("map-type")}
									>
										<SelectValue placeholder="- Select a type -" />
									</SelectTrigger>
									<SelectContent>
										{TYPES.map((t) => (
											<SelectItem key={t} value={t}>
												{t}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								{form.error("map-type")}
							</Field>
							<Field>
								<FieldLabel htmlFor="map-name">Map name</FieldLabel>
								<Input
									id="map-name"
									maxLength={128}
									onChange={(e) => {
										setMapName(e.target.value);
										form.clear("map-name");
									}}
									{...form.invalid("map-name")}
									placeholder="mvm_ghost_town"
									required
									value={mapName}
								/>
								{form.error("map-name")}
							</Field>
							<Field>
								<FieldLabel htmlFor="map-link">
									Map link (if applicable)
								</FieldLabel>
								<Input
									id="map-link"
									onChange={(e) => {
										setLink(e.target.value);
										form.clear("map-link");
									}}
									{...form.invalid("map-link")}
									placeholder="https://gamebanana.com/maps/999999"
									type="url"
									value={link}
								/>
								{form.error("map-link")}
								<FieldDescription className="flex items-start gap-1.5">
									<InfoIcon className="mt-0.5 size-3.5 shrink-0" />
									You need to provide a url to the map's official page for us to
									review and obtain the map.
								</FieldDescription>
							</Field>
							<Field>
								<FieldLabel htmlFor="map-reason">Reason</FieldLabel>
								<Textarea
									id="map-reason"
									maxLength={2000}
									onChange={(e) => {
										setReason(e.target.value);
										form.clear("map-reason");
									}}
									{...form.invalid("map-reason")}
									required
									rows={4}
									value={reason}
								/>
								{form.error("map-reason")}
							</Field>
							<Button disabled={mutation.isPending} type="submit">
								Request
							</Button>
						</FieldGroup>
					</form>
				) : null}
				{me || isPending ? null : (
					<div className="space-y-3 text-sm">
						<p className="text-muted-foreground">Sign in to request a map.</p>
						<SteamSignInButton />
					</div>
				)}
				{me ? <MyRequests /> : null}
			</CardContent>
		</Card>
	);
}
