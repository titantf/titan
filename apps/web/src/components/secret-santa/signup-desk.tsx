"use client";

import type {
	SantaEventView,
	SantaLike,
	SantaViewer,
} from "@hype/contracts/secret-santa";
import {
	SANTA_BAN_YEARS,
	SANTA_GIFT_MAX_ITEMS,
	SANTA_WISH_MAX,
} from "@hype/contracts/secret-santa";
import { Button } from "@hype/ui/components/button";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import type { FormEvent, ReactNode } from "react";
import { useId, useState } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { formatCredits, formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";

import { missingText, utcStamp } from "./format";
import { LikeChip, LikesPicker } from "./likes-picker";
import type { SantaActions } from "./use-santa";

export function Panel({
	title,
	children,
	aside,
}: {
	title: string;
	children: ReactNode;
	aside?: ReactNode;
}) {
	return (
		<section className="bg-card rounded-2xl p-4 sm:p-6">
			<div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 className="font-display text-2xl leading-none font-extrabold uppercase">
					{title}
				</h2>
				{aside}
			</div>
			{children}
		</section>
	);
}

/** "Level 10 needed. You are level 6.": exactly what is missing. */
export function NotEligible({ viewer }: { viewer: SantaViewer }) {
	return (
		<Panel title="You cannot join yet">
			<p className="text-muted-foreground">
				Secret Santa is for players who have been around for a while, so that
				nobody signs up a new account only to receive a gift.
			</p>
			<ul className="mt-4 space-y-2">
				{viewer.eligibility.missing.map((m) => (
					<li
						className="bg-warning/10 rounded-xl px-4 py-3 font-medium"
						key={m.code}
					>
						{missingText(m)}
					</li>
				))}
			</ul>
		</Panel>
	);
}

/** Sign up, or edit the wish note and likes, until sign-ups close. */
export function SignupForm({
	event,
	viewer,
	actions,
}: {
	event: SantaEventView;
	viewer: SantaViewer;
	actions: SantaActions;
}) {
	const id = useId();
	const { entry } = viewer;
	const [wish, setWish] = useState(entry?.wish ?? "");
	const [likes, setLikes] = useState<SantaLike[]>(entry?.likes ?? []);
	const joined = Boolean(entry);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		actions.save.mutate(
			{
				likes: likes.map((l) => ({ kind: l.kind, value: l.value })),
				wish,
			},
			{
				onSuccess: () =>
					toast.success(
						joined ? "Your wish note is saved." : "You are signed up."
					),
			}
		);
	};
	return (
		<Panel
			aside={
				<p className="text-muted-foreground text-sm tabular-nums">
					{formatNumber(event.joinedCount)}{" "}
					{event.joinedCount === 1 ? "player has" : "players have"} signed up
				</p>
			}
			title={joined ? "You are signed up" : "Sign up"}
		>
			<form className="space-y-5" noValidate onSubmit={submit}>
				<div className="space-y-1.5">
					<div className="flex items-baseline justify-between gap-3">
						<Label htmlFor={`${id}-wish`}>Wish note for your Santa</Label>
						<span className="text-muted-foreground text-xs tabular-nums">
							{wish.length} of {SANTA_WISH_MAX}
						</span>
					</div>
					<Textarea
						id={`${id}-wish`}
						maxLength={SANTA_WISH_MAX}
						onChange={(e) => setWish(e.target.value)}
						placeholder="A hint helps: a class you play, a kind of item you collect."
						rows={3}
						value={wish}
					/>
				</div>
				<LikesPicker onChange={setLikes} value={likes} />
				<p className="bg-tint text-muted-foreground rounded-xl px-4 py-3 text-sm">
					Signing up costs nothing and takes nothing from your inventory. After
					sign-ups close on {utcStamp(event.schedule.signupClosesAt)} you have
					24 hours to come back and confirm.
				</p>
				<div className="flex flex-wrap items-center gap-2">
					<Button disabled={actions.save.isPending} size="lg" type="submit">
						{joined ? "Save changes" : "Sign up for Secret Santa"}
					</Button>
					{joined ? (
						<ConfirmButton
							confirmLabel="Leave"
							description="Your wish note is deleted. You can sign up again until sign-ups close."
							disabled={actions.leave.isPending}
							onConfirm={() =>
								actions.leave.mutate(undefined, {
									onSuccess: () => toast.success("You left Secret Santa."),
								})
							}
							size="default"
							title="Leave Secret Santa?"
							variant="ghost"
						>
							Leave
						</ConfirmButton>
					) : null}
				</div>
			</form>
		</Panel>
	);
}

/** The rules a player agrees to when they press "I'm in". */
export function RuleList({ event }: { event: SantaEventView }) {
	const rules = [
		`You send a gift of 1 to ${SANTA_GIFT_MAX_ITEMS} items from your Titan inventory.`,
		`Each item must be worth more than ${formatCredits(event.minItemValueCents)} at the shop price.`,
		`You wrap it before ${utcStamp(event.schedule.giftDeadlineAt)}.`,
		`If you are matched and wrap nothing, you receive nothing and cannot join Secret Santa for ${SANTA_BAN_YEARS} years.`,
	];
	return (
		<ol className="sd-sheet space-y-2.5 rounded-2xl p-5">
			{rules.map((rule, i) => (
				<li className="flex gap-3" key={rule}>
					<span
						aria-hidden="true"
						className="sd-wax flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums"
					>
						{i + 1}
					</span>
					<span className="font-medium">{rule}</span>
				</li>
			))}
		</ol>
	);
}

/** The 24 hour confirmation: the rules, then "I'm in". */
export function ConfirmPanel({
	event,
	viewer,
	actions,
}: {
	event: SantaEventView;
	viewer: SantaViewer;
	actions: SantaActions;
}) {
	const confirmed = viewer.entry?.state === "confirmed";
	return (
		<Panel title={confirmed ? "You are in" : "Confirm you are in"}>
			<p className="text-muted-foreground mb-4">
				{confirmed
					? `You confirmed. Players are matched on ${utcStamp(event.schedule.confirmClosesAt)}; come back then to see who you give to.`
					: `Sign-ups are closed. Press "I'm in" before ${utcStamp(event.schedule.confirmClosesAt)} to be matched. If you do not, you are simply left out: no penalty.`}
			</p>
			<RuleList event={event} />
			{viewer.entry && viewer.entry.likes.length > 0 ? (
				<ul aria-label="What you like" className="mt-4 flex flex-wrap gap-1.5">
					{viewer.entry.likes.map((like) => (
						<li key={`${like.kind}:${like.value}`}>
							<LikeChip like={like} />
						</li>
					))}
				</ul>
			) : null}
			{confirmed ? null : (
				<Button
					className="mt-5"
					disabled={actions.confirm.isPending}
					onClick={() =>
						actions.confirm.mutate(undefined, {
							onSuccess: () => toast.success("You are in."),
						})
					}
					size="lg"
				>
					I'm in
				</Button>
			)}
		</Panel>
	);
}
