"use client";

// Add a creator sponsorship on a sponsor's behalf, or edit one
// (/admin/sponsorships, #1363). A dialog on a computer, a drawer from the
// bottom on a phone (the Dialog default).
import {
	SPONSORSHIP_LIMITS,
	type SponsorshipDetail,
} from "@hype/contracts/admin-sponsorships";
import {
	CREATOR_HANDLE_HINT,
	CREATOR_HANDLE_PATTERN,
} from "@hype/contracts/creator-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useId, useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import {
	type PickedPlayer,
	PlayerField,
} from "@/components/admin/pickers/player-field";
import { GemsIcon } from "@/components/core/currency-icon";
import { toast } from "@/lib/toast";

import { useCreateSponsorship, useUpdateSponsorship } from "./use-sponsorships";

interface Draft {
	description: string;
	link: string;
	rewardGems: string;
	server: string;
	status: "pending" | "rejected";
	youtubeHandle: string;
}

const EMPTY: Draft = {
	description: "",
	link: "",
	rewardGems: "",
	server: "",
	status: "pending",
	youtubeHandle: "",
};

const draftOf = (s: SponsorshipDetail): Draft => ({
	description: s.description,
	link: s.link,
	rewardGems: s.rewardGems === null ? "" : String(s.rewardGems),
	server: s.server,
	status: s.status === "rejected" ? "rejected" : "pending",
	youtubeHandle: s.youtubeHandle,
});

const gemsOf = (text: string): number | null =>
	text.trim() === "" ? null : Number(text);

const STATUS_OPTIONS = [
	{ label: "Pending", value: "pending" },
	{ label: "Rejected", value: "rejected" },
] as const;

function Fields({
	draft,
	set,
	children,
}: {
	draft: Draft;
	set: (patch: Partial<Draft>) => void;
	children?: ReactNode;
}) {
	const id = useId();
	return (
		<div className="grid gap-4">
			<Field>
				<FieldLabel htmlFor={`${id}-link`}>YouTube video</FieldLabel>
				<Input
					id={`${id}-link`}
					inputMode="url"
					maxLength={500}
					onChange={(e) => set({ link: e.target.value })}
					placeholder="https://www.youtube.com/watch?v=…"
					required
					value={draft.link}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-handle`}>YouTube channel handle</FieldLabel>
				<Input
					autoComplete="off"
					id={`${id}-handle`}
					maxLength={129}
					onChange={(e) => set({ youtubeHandle: e.target.value })}
					pattern={CREATOR_HANDLE_PATTERN}
					placeholder="@TheirChannel"
					required
					title={CREATOR_HANDLE_HINT}
					value={draft.youtubeHandle}
				/>
			</Field>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field>
					<FieldLabel htmlFor={`${id}-server`}>Server</FieldLabel>
					<Input
						id={`${id}-server`}
						maxLength={SPONSORSHIP_LIMITS.serverMax}
						onChange={(e) => set({ server: e.target.value })}
						placeholder="The server the video shows"
						value={draft.server}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor={`${id}-gems`}>
						<GemsIcon className="size-3.5" />
						Gems paid
					</FieldLabel>
					<Input
						id={`${id}-gems`}
						inputMode="numeric"
						max={SPONSORSHIP_LIMITS.rewardMax}
						min={0}
						onChange={(e) => set({ rewardGems: e.target.value })}
						placeholder="Not paid yet"
						step={1}
						type="number"
						value={draft.rewardGems}
					/>
				</Field>
			</div>
			<Field>
				<FieldLabel htmlFor={`${id}-description`}>Description</FieldLabel>
				<Textarea
					id={`${id}-description`}
					maxLength={SPONSORSHIP_LIMITS.descriptionMax}
					onChange={(e) => set({ description: e.target.value })}
					rows={3}
					value={draft.description}
				/>
			</Field>
			{children}
		</div>
	);
}

function EditorDialog({
	open,
	onOpenChange,
	title,
	description,
	busy,
	submitLabel,
	onSubmit,
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	busy: boolean;
	submitLabel: string;
	onSubmit: () => void;
	children: ReactNode;
}) {
	const submit = (e: FormEvent) => {
		e.preventDefault();
		onSubmit();
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<form className="grid gap-4" onSubmit={submit}>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
					{children}
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={busy} type="submit">
							{submitLabel}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** "Add sponsorship": staff record one for a sponsor, then open it. */
export function AddSponsorshipButton() {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState(EMPTY);
	const [player, setPlayer] = useState<PickedPlayer | null>(null);
	const [missing, setMissing] = useState(false);
	const create = useCreateSponsorship((created) => {
		setOpen(false);
		setDraft(EMPTY);
		setPlayer(null);
		toast.success(
			"Sponsorship added. The sponsor can follow it under Tickets."
		);
		router.push(`/admin/sponsorships/${created.id}` as Route);
	});
	return (
		<>
			<Button
				className="pointer-coarse:h-11 max-sm:h-11"
				onClick={() => setOpen(true)}
			>
				Add sponsorship
			</Button>
			<EditorDialog
				busy={create.isPending}
				description="For a sponsor who asked outside the website. Logged in the staff log."
				onOpenChange={setOpen}
				onSubmit={() => {
					if (!player) {
						setMissing(true);
						return;
					}
					create.mutate({
						description: draft.description,
						link: draft.link,
						rewardGems: gemsOf(draft.rewardGems),
						server: draft.server,
						steamId: player.steamId,
						youtubeHandle: draft.youtubeHandle,
					});
				}}
				open={open}
				submitLabel={create.isPending ? "Adding…" : "Add sponsorship"}
				title="Add a sponsorship"
			>
				<Field>
					<PlayerField
						balances={false}
						label="Sponsor"
						onChange={(picked) => {
							setPlayer(picked);
							setMissing(false);
						}}
						value={player}
					/>
					{missing ? <FieldError>Choose the sponsor.</FieldError> : null}
					<FieldDescription>
						They can follow it under Tickets, as if they had sent it.
					</FieldDescription>
				</Field>
				<Fields
					draft={draft}
					set={(patch) => setDraft((d) => ({ ...d, ...patch }))}
				/>
			</EditorDialog>
		</>
	);
}

/** "Edit": every field but the sponsor; the status while not approved. */
export function EditSponsorshipButton({
	sponsorship,
}: {
	sponsorship: SponsorshipDetail;
}) {
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState(() => draftOf(sponsorship));
	const update = useUpdateSponsorship(sponsorship.id, () => {
		setOpen(false);
		toast.success("Sponsorship saved.");
	});
	const approved = sponsorship.status === "approved";
	const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
	return (
		<>
			<Button
				onClick={() => {
					setDraft(draftOf(sponsorship));
					setOpen(true);
				}}
				variant="secondary"
			>
				Edit
			</Button>
			<EditorDialog
				busy={update.isPending}
				description="Changes are logged in the staff log."
				onOpenChange={setOpen}
				onSubmit={() =>
					update.mutate({
						description: draft.description,
						link: draft.link,
						rewardGems: gemsOf(draft.rewardGems),
						server: draft.server,
						youtubeHandle: draft.youtubeHandle,
						...(approved ? {} : { status: draft.status }),
					})
				}
				open={open}
				submitLabel={update.isPending ? "Saving…" : "Save"}
				title="Edit sponsorship"
			>
				<Fields draft={draft} set={set}>
					{approved ? null : (
						<Field>
							<p className="font-medium text-sm">Status</p>
							<FilterChips
								label="Status"
								onChange={(status) => set({ status })}
								options={STATUS_OPTIONS}
								value={draft.status}
							/>
							<FieldDescription>
								Approve with "Approve sponsorship": it gives the YouTuber tag.
							</FieldDescription>
						</Field>
					)}
				</Fields>
			</EditorDialog>
		</>
	);
}
