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
import { OptionSelect } from "@hype/ui/components/option-select";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { InfoIcon } from "lucide-react";
import Link from "next/link";
import { SendError } from "@/components/core/send-error";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { ticketPath } from "@/components/support/format";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { ApiError, api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { draftKey } from "@/lib/form-draft";
import { toast } from "@/lib/toast";

import type { MapRequestItem } from "./types";

const TYPES = ["Map Addition", "Map Update", "Map Removal"] as const;
const TYPE_OPTIONS = TYPES.map((t) => ({ label: t, value: t }));
const HTTP_URL = /^https?:\/\/\S+$/i;
const EMPTY = { link: "", mapName: "", reason: "", type: "" };
const MINE_KEY = ["servers", "map-requests", "mine"] as const;

function requestError(error: unknown): string {
	if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
		return "Check the request: the server refused one of its fields.";
	}
	if (error instanceof ApiError && error.status === 401) {
		return "Your session has ended. Sign in again to send the request: what you typed is kept.";
	}
	return error instanceof ApiError && error.status === 429
		? "You have sent too many requests. Try again later."
		: "An error has occurred. Please try again later.";
}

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
			<h3 className="font-medium text-sm">Your requests</h3>
			<ul className="space-y-1.5 text-sm">
				{data.items.map((r) => (
					<li className="space-y-1 rounded-lg bg-muted/60 p-3" key={r.id}>
						<div className="flex items-center justify-between gap-2">
							{r.number ? (
								<Link
									className="truncate font-medium text-xs underline-offset-4 hover:underline"
									href={ticketPath(r.number)}
								>
									{r.mapName}
								</Link>
							) : (
								<span className="truncate font-medium text-xs">
									{r.mapName}
								</span>
							)}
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
	const attempt = useAttemptKey();
	const [draft, setDraft, clearDraft] = useSessionDraft(
		draftKey("map-request", me?.user.id),
		EMPTY
	);
	const { link, mapName, reason, type } = draft;
	const set = (part: Partial<typeof EMPTY>) =>
		setDraft((now) => ({ ...now, ...part }));
	const form = useFormErrors();

	const mutation = useMutation({
		mutationFn: () =>
			api.post("/api/servers/maps/requests", draft, {
				idempotencyKey: attempt.keyFor(draft),
			}),
		onError: (error) => {
			attempt.settle(error);
			toast.error(requestError(error));
		},
		onSuccess: () => {
			toast.success("Map request sent. Staff answer in My requests.");
			attempt.reset();
			clearDraft();
			setDraft(EMPTY);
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
								"map-link":
									link === "" || HTTP_URL.test(link)
										? null
										: "Enter a full URL (https://…).",
								"map-name": mapName.trim() ? null : "This field is required.",
								"map-reason": reason.trim() ? null : "This field is required.",
								"map-type": type ? null : "Choose a request type.",
							})
						)}
					>
						<FieldGroup>
							<Field>
								<FieldLabel htmlFor="map-type">Request type</FieldLabel>
								<OptionSelect
									className="w-full"
									// Sent: what is chosen or typed now would be gone with it.
									disabled={mutation.isPending}
									id="map-type"
									{...form.invalid("map-type")}
									onValueChange={(v) => {
										set({ type: v });
										form.clear("map-type");
									}}
									options={TYPE_OPTIONS}
									placeholder="- Select a type -"
									value={type}
								/>
								{form.error("map-type")}
							</Field>
							<Field>
								<FieldLabel htmlFor="map-name">Map name</FieldLabel>
								<Input
									id="map-name"
									maxLength={128}
									onChange={(e) => {
										set({ mapName: e.target.value });
										form.clear("map-name");
									}}
									{...form.invalid("map-name")}
									placeholder="mvm_ghost_town"
									readOnly={mutation.isPending}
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
									maxLength={500}
									onChange={(e) => {
										set({ link: e.target.value });
										form.clear("map-link");
									}}
									{...form.invalid("map-link")}
									placeholder="https://gamebanana.com/maps/999999"
									readOnly={mutation.isPending}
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
										set({ reason: e.target.value });
										form.clear("map-reason");
									}}
									{...form.invalid("map-reason")}
									readOnly={mutation.isPending}
									required
									rows={4}
									value={reason}
								/>
								{form.error("map-reason")}
							</Field>
							<SendError error={mutation.error} say={requestError} />
							<Button busy={mutation.isPending} type="submit">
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
