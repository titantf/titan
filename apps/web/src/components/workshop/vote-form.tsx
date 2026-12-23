"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Alert, AlertDescription, AlertTitle } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery } from "@tanstack/react-query";
import { TicketIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PictureField } from "@/components/core/picture-field";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import { useHydrated } from "@/hooks/use-hydrated";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api, newIdempotencyKey } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";
import { fromViewerInput, toViewerInput } from "@/lib/utc";
import { viewerZone, zonePlace } from "@/lib/zone";

import {
	errorMessage,
	ReasonDialog,
	StringListInput,
	TagsInput,
} from "./client";
import { FormSection } from "./shared";
import type { CreateVoteResult, VoteDetail } from "./types";

const WEEK_MS = 7 * 86_400_000;

/** The end as a `datetime-local` value in `zone`; a week from now when there is none. */
const endInput = (iso: string | null, zone: string): string =>
	toViewerInput(iso ?? Date.now() + WEEK_MS, zone);

const dollars = (amount: number) =>
	amount > 0 ? (amount / 100).toFixed(2) : "";
const toCents = (value: string) => {
	const n = Number.parseFloat(value);
	return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

function SwitchRow({
	id,
	label,
	description,
	checked,
	onChange,
}: {
	id: string;
	label: string;
	description?: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex items-start justify-between gap-4 rounded-lg bg-tint p-3">
			<div className="space-y-0.5">
				<Label htmlFor={id}>{label}</Label>
				{description ? (
					<p className="text-muted-foreground text-xs">{description}</p>
				) : null}
			</div>
			<Switch checked={checked} id={id} onCheckedChange={onChange} />
		</div>
	);
}

function initialVoteState(zone: string, initial?: VoteDetail) {
	const v = initial?.vote;
	if (!v) {
		return {
			allowMultiple: false,
			allowTickets: false,
			banner: "",
			description: "",
			endsAt: endInput(null, zone),
			maxReward: "",
			minReward: "",
			noEnd: false,
			official: false,
			options: ["", ""],
			tags: [] as string[],
			title: "",
		};
	}
	return {
		allowMultiple: v.allowMultiple,
		allowTickets: v.allowVotingTickets,
		banner: v.banner,
		description: v.description,
		endsAt: endInput(v.endsAt, zone),
		maxReward: dollars(v.maxReward),
		minReward: dollars(v.minReward),
		noEnd: v.endsAt === null,
		official: v.official,
		options: initial.options.map((o) => o.text),
		tags: v.tags,
		title: v.title,
	};
}

function DeleteVoteButton({ vote }: { vote: VoteDetail["vote"] }) {
	const router = useRouter();
	const remove = useMutation({
		mutationFn: ({ reason, all }: { reason: string; all: boolean }) =>
			api.delete(`/api/workshop/votes/${vote.id}`, { all, reason }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Vote deleted.");
			router.push("/votes?scope=mine");
			router.refresh();
		},
	});
	const isRepeating = Boolean(vote.parentId) || vote.repeatInterval !== "0";
	return (
		<ReasonDialog
			confirmLabel="Delete"
			description="The vote will be hidden from the board."
			extraAction={
				isRepeating
					? {
							label: "Delete All (including repeats)",
							onConfirm: (reason) => remove.mutate({ all: true, reason }),
						}
					: undefined
			}
			onConfirm={(reason) => remove.mutate({ all: false, reason })}
			pending={remove.isPending}
			title="Delete vote"
			trigger={
				<Button type="button" variant="destructive">
					Delete
				</Button>
			}
		/>
	);
}

/** Create (/votes/new) or edit (/votes/[id]/edit) a vote. */
export function VoteForm({
	initial,
	hasResponses = false,
}: {
	initial?: VoteDetail;
	hasResponses?: boolean;
}) {
	const router = useRouter();
	const invalidateMe = useInvalidateMe();
	const { data: me, isLoading: meLoading } = useMe();
	const role = roleOf(me);
	const isMod = hasRole(role, "mod");
	const isMaster = hasRole(role, "root");
	const editing = Boolean(initial);
	const v = initial?.vote;

	const tickets = useQuery({
		enabled: !editing && Boolean(me),
		queryFn: () => api.get<{ count: number }>("/api/workshop/votes/tickets"),
		queryKey: ["workshop", "tickets"],
	});

	// One key per form attempt: a retry after a network error replays the
	// original creation instead of spending a second voting ticket.
	const [attemptKey] = useState(newIdempotencyKey);
	// The end is typed in the viewer's time zone, the same one for as long as
	// the form is open. The server doesn't know it, so the field is empty and
	// locked until hydrated.
	const hydrated = useHydrated();
	const [zone] = useState(viewerZone);
	const [init] = useState(() => initialVoteState(zone, initial));
	const [title, setTitle] = useState(init.title);
	const [banner, setBanner] = useState(init.banner);
	const [description, setDescription] = useState(init.description);
	const [minReward, setMinReward] = useState(init.minReward);
	const [maxReward, setMaxReward] = useState(init.maxReward);
	const [tags, setTags] = useState<string[]>(init.tags);
	const [allowMultiple, setAllowMultiple] = useState(init.allowMultiple);
	const [allowTickets, setAllowTickets] = useState(init.allowTickets);
	const [official, setOfficial] = useState(init.official);
	const [options, setOptions] = useState<string[]>(init.options);
	const [noEnd, setNoEnd] = useState(init.noEnd);
	const [endsAt, setEndsAt] = useState(init.endsAt);

	const body = () => ({
		allowMultiple,
		allowVotingTickets: allowTickets,
		banner: banner.trim(),
		description,
		// Never null by accident (that is "No End"): the API refuses "".
		endsAt: noEnd ? null : (fromViewerInput(endsAt, zone) ?? ""),
		...(isMaster
			? { maxReward: toCents(maxReward), minReward: toCents(minReward) }
			: {}),
		...(isMod ? { official } : {}),
		options: options.map((o) => o.trim()).filter(Boolean),
		tags,
		title: title.trim(),
	});

	const save = useMutation({
		mutationFn: () =>
			editing && v
				? api.patch<{ id: string }>(`/api/workshop/votes/${v.id}`, body())
				: api.post<CreateVoteResult>("/api/workshop/votes", body(), {
						idempotencyKey: attemptKey,
					}),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (data) => {
			toast.success(
				editing ? "Vote updated." : "Vote was successfully created."
			);
			invalidateMe();
			router.push(`/votes/${data.id}`);
			router.refresh();
		},
	});

	if (!editing && (meLoading || tickets.isLoading)) {
		return <Skeleton className="h-96 w-full" />;
	}
	const ticketCount = tickets.data?.count ?? 0;
	if (!editing && ticketCount === 0) {
		return (
			<Empty className="border">
				<EmptyHeader>
					<TicketIcon className="mx-auto size-8 text-muted-foreground" />
					<EmptyTitle>No Voting Tickets</EmptyTitle>
					<EmptyDescription>
						You need 1 voting ticket to create a vote. Get these from the item
						shop or from opening chests and supplies.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	const optionsLocked = editing && hasResponses;

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				save.mutate();
			}}
		>
			<FormSection step={1} title="Vote Details">
				<div className="grid gap-2">
					<Label htmlFor="vote-title">Question *</Label>
					<Input
						id="vote-title"
						maxLength={200}
						onChange={(e) => setTitle(e.target.value)}
						required
						value={title}
					/>
				</div>
				<div className="grid gap-2">
					<Label htmlFor="vote-banner">Banner</Label>
					<PictureField
						id="vote-banner"
						onChange={setBanner}
						placeholder="https://… (leave empty for a default)"
						value={banner}
					/>
				</div>
				<div className="grid gap-2">
					<Label htmlFor="vote-description">Details</Label>
					<MarkdownEditor
						id="vote-description"
						onChange={setDescription}
						value={description}
					/>
				</div>
			</FormSection>
			<FormSection step={2} title="Additional Details">
				{isMaster ? (
					<div className="grid grid-cols-2 gap-3">
						<div className="grid gap-2">
							<Label htmlFor="vote-min">Min Reward ($)</Label>
							<Input
								id="vote-min"
								min="0"
								onChange={(e) => setMinReward(e.target.value)}
								step="0.1"
								type="number"
								value={minReward}
							/>
						</div>
						<div className="grid gap-2">
							<Label htmlFor="vote-max">Max Reward ($)</Label>
							<Input
								id="vote-max"
								min="0"
								onChange={(e) => setMaxReward(e.target.value)}
								step="0.1"
								type="number"
								value={maxReward}
							/>
						</div>
					</div>
				) : null}
				<div className="grid gap-2">
					<Label htmlFor="vote-tags">Tags</Label>
					<TagsInput id="vote-tags" onChange={setTags} value={tags} />
				</div>
				<SwitchRow
					checked={allowMultiple}
					description="Voters may pick more than one option."
					id="vote-multiple"
					label="Multiple Choice"
					onChange={setAllowMultiple}
				/>
				<SwitchRow
					checked={allowTickets}
					description="Voters can spend voting tickets for extra votes."
					id="vote-tickets"
					label="Allow Voting Tickets"
					onChange={setAllowTickets}
				/>
				{isMod ? (
					<SwitchRow
						checked={official}
						description="Show this vote in the Featured section."
						id="vote-official"
						label="Featured"
						onChange={setOfficial}
					/>
				) : null}
			</FormSection>
			<FormSection step={3} title="Options">
				{optionsLocked ? (
					<Alert>
						<AlertTitle>Options are locked</AlertTitle>
						<AlertDescription>
							People have already started voting. To change the options, close
							this vote and make a new one.
						</AlertDescription>
					</Alert>
				) : null}
				<StringListInput
					disabled={optionsLocked}
					min={1}
					onChange={setOptions}
					placeholder={(i) => `Option ${i + 1}`}
					values={options}
				/>
			</FormSection>
			<FormSection step={4} title="Voting Period">
				<SwitchRow
					checked={noEnd}
					description="Keep the vote open until it is closed manually."
					id="vote-noend"
					label="No End"
					onChange={setNoEnd}
				/>
				{noEnd ? null : (
					<div className="flex flex-wrap items-end gap-2">
						<div className="grid gap-2">
							<Label htmlFor="vote-ends">
								{hydrated ? `Ends On (${zonePlace(zone)})` : "Ends On"}
							</Label>
							<Input
								disabled={!hydrated}
								id="vote-ends"
								onChange={(e) => setEndsAt(e.target.value)}
								required
								type="datetime-local"
								value={hydrated ? endsAt : ""}
							/>
						</div>
						<Button
							disabled={!hydrated}
							onClick={() => setEndsAt(toViewerInput(Date.now(), zone))}
							type="button"
							variant="outline"
						>
							Now
						</Button>
					</div>
				)}
			</FormSection>
			<div className="flex flex-wrap items-center justify-between gap-2 pt-4">
				{v && !v.deleted ? <DeleteVoteButton vote={v} /> : <span />}
				<Button disabled={save.isPending || !hydrated} type="submit">
					{editing ? "Save" : `Create (1 / ${ticketCount} tickets)`}
				</Button>
			</div>
		</form>
	);
}
