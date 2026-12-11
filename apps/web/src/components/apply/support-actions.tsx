"use client";

import type {
	CandidateBoard,
	VoteResult,
} from "@hype/contracts/staff-applications";
import {
	CONCERN_MAX,
	SUPPORT_NOTE_MAX,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { FlagIcon, HandHeartIcon, UndoIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";

type Vote = "support" | "concern" | null;

function NoteDialog({
	open,
	onOpenChange,
	title,
	description,
	label,
	hint,
	max,
	required,
	confirm,
	pending,
	onConfirm,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	label: string;
	hint: string;
	max: number;
	required: boolean;
	confirm: string;
	pending: boolean;
	onConfirm: (text: string) => void;
}) {
	const id = useId();
	const [text, setText] = useState("");
	const ok = !required || text.trim().length > 0;
	return (
		<Dialog
			onOpenChange={(next) => {
				onOpenChange(next);
				if (!next) {
					setText("");
				}
			}}
			open={open}
		>
			<DialogContent>
				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						if (ok) {
							onConfirm(text.trim());
						}
					}}
				>
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>{description}</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={id}>{label}</FieldLabel>
						<Textarea
							id={id}
							maxLength={max}
							onChange={(e) => setText(e.target.value)}
							required={required}
							rows={3}
							value={text}
						/>
						<FieldDescription>
							{hint} {text.length}/{max}
						</FieldDescription>
					</Field>
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="ghost"
						>
							Cancel
						</Button>
						<Button disabled={!ok || pending} type="submit">
							{confirm}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** The viewer's current vote, with a way to take it back. */
function CurrentVote({
	name,
	onWithdraw,
	pending,
	supportOpen,
	vote,
}: {
	name: string;
	onWithdraw: () => void;
	pending: boolean;
	supportOpen: boolean;
	vote: "support" | "concern";
}) {
	const withdrawButton = (
		<Button disabled={pending} onClick={onWithdraw} size="sm" variant="ghost">
			<UndoIcon /> Withdraw
		</Button>
	);
	if (vote === "support") {
		return (
			<div className="flex flex-wrap items-center gap-2">
				<span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-3 py-1.5 font-medium text-sm text-success">
					<HandHeartIcon className="size-4" /> You back {name}
				</span>
				{supportOpen ? withdrawButton : null}
			</div>
		);
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<span className="text-muted-foreground text-sm">
				You sent staff a concern.
			</span>
			{withdrawButton}
		</div>
	);
}

/** Why the viewer can't back anyone right now, or null. */
function supportNotice(
	viewer: CandidateBoard["viewer"],
	supportOpen: boolean
): { blocked: boolean; full: boolean; text: string | null } {
	const full = (viewer?.activeSupports ?? 0) >= SUPPORT_RULES.maxActiveSupports;
	const blocked = viewer && !viewer.canSupport ? viewer.reason : null;
	if (blocked) {
		return { blocked: true, full, text: blocked };
	}
	return {
		blocked: false,
		full,
		text:
			full && supportOpen
				? `You already back ${SUPPORT_RULES.maxActiveSupports} candidates. Withdraw one to back another.`
				: null,
	};
}

/** Back and concern buttons with their note dialogs (no vote yet). */
function VoteButtons({
	base,
	compact,
	name,
	onDone,
	supportOpen,
	viewer,
}: {
	base: string;
	compact: boolean;
	name: string;
	onDone: () => void;
	supportOpen: boolean;
	viewer: CandidateBoard["viewer"];
}) {
	const [dialog, setDialog] = useState<"support" | "concern" | null>(null);
	const done = () => {
		setDialog(null);
		onDone();
	};
	const back = useSubmit(
		(note: string) => api.put<VoteResult>(`${base}/support`, { note }),
		{ onSuccess: done, success: `You're backing ${name}.` }
	);
	const flag = useSubmit(
		(reason: string) => api.put<VoteResult>(`${base}/concern`, { reason }),
		{ onSuccess: done, success: "Sent to staff. Only they can read it." }
	);
	const notice = supportNotice(viewer, supportOpen);
	const size = compact ? "sm" : "default";

	return (
		<div className="flex flex-wrap items-center gap-2">
			{supportOpen ? (
				<Button
					disabled={notice.blocked || notice.full}
					onClick={() => setDialog("support")}
					size={size}
				>
					<HandHeartIcon /> {compact ? "Back" : `Back ${name}`}
				</Button>
			) : (
				<span className="text-muted-foreground text-sm">
					Support closed. Staff are reviewing.
				</span>
			)}
			{notice.blocked ? null : (
				<Button
					onClick={() => setDialog("concern")}
					size={size}
					variant="ghost"
				>
					<FlagIcon /> {compact ? "Concern" : "Tell staff a concern"}
				</Button>
			)}
			{notice.text ? (
				<p className="w-full text-muted-foreground text-xs">{notice.text}</p>
			) : null}
			<NoteDialog
				confirm="Back them"
				description={`Your name shows on ${name}'s page. You can back up to ${SUPPORT_RULES.maxActiveSupports} candidates at a time.`}
				hint="Optional, shown publicly."
				label="Why are they a good fit?"
				max={SUPPORT_NOTE_MAX}
				onConfirm={(note) => back.mutate(note)}
				onOpenChange={(o) => setDialog(o ? "support" : null)}
				open={dialog === "support"}
				pending={back.isPending}
				required={false}
				title={`Back ${name}`}
			/>
			<NoteDialog
				confirm="Send to staff"
				description="Only staff read this. The candidate never sees your name or your words."
				hint="Stick to what you saw yourself."
				label="What should staff know?"
				max={CONCERN_MAX}
				onConfirm={(reason) => flag.mutate(reason)}
				onOpenChange={(o) => setDialog(o ? "concern" : null)}
				open={dialog === "concern"}
				pending={flag.isPending}
				required
				title={`A concern about ${name}`}
			/>
		</div>
	);
}

/**
 * Back / withdraw / private concern for one candidate. Refreshes the server
 * page after each change so counts and the viewer's slots stay true.
 */
export function SupportActions({
	candidateId,
	name,
	own,
	signedIn,
	supportOpen,
	viewer,
	vote,
	compact = false,
}: {
	candidateId: string;
	name: string;
	own: boolean;
	signedIn: boolean;
	supportOpen: boolean;
	viewer: CandidateBoard["viewer"];
	vote: Vote;
	compact?: boolean;
}) {
	const router = useRouter();
	const base = `/api/support/candidates/${candidateId}`;
	const refresh = () => router.refresh();
	const withdraw = useSubmit(() => api.delete<VoteResult>(`${base}/vote`), {
		onSuccess: refresh,
		success: "Withdrawn.",
	});

	if (own) {
		return (
			<p className="text-muted-foreground text-sm">This is your candidacy.</p>
		);
	}
	if (!signedIn) {
		return supportOpen ? (
			<SteamSignInButton
				callbackURL={`/apply/candidates/${candidateId}`}
				label="Sign in to back"
			/>
		) : null;
	}
	if (vote) {
		return (
			<CurrentVote
				name={name}
				onWithdraw={() => withdraw.mutate(undefined)}
				pending={withdraw.isPending}
				supportOpen={supportOpen}
				vote={vote}
			/>
		);
	}
	return (
		<VoteButtons
			base={base}
			compact={compact}
			name={name}
			onDone={refresh}
			supportOpen={supportOpen}
			viewer={viewer}
		/>
	);
}
