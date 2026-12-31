"use client";

import { Button } from "@hype/ui/components/button";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Textarea } from "@hype/ui/components/textarea";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/support/use-submit";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { api } from "@/lib/api-client";

import { ticketPath } from "./format";

const THANKS =
	"Thank you for making the servers a better place to play. We will get back to you as soon as we review the report.";

const NICKNAME_MAX = 100;

/** The browser takes spaces for an answer; the server does not. */
const needed = (value: string) =>
	value.trim() ? null : "This field is required.";

function Disclaimer({ children }: { children: string }) {
	return (
		<div className="rounded-xl bg-tint p-3 text-muted-foreground text-xs">
			<p className="mb-1 font-medium text-foreground">Submission</p>
			{children}
		</div>
	);
}

/**
 * What the player types stays in this tab until the report is sent, so signing
 * in again or a refresh keeps it; `userId` keeps it from the next account in
 * the same tab. Sent, it opens the report (#2065).
 */
export function PlayerReportForm({
	name,
	steamId,
	userId,
}: {
	/** The site's name of the player of `steamId`, when they have an account. */
	name?: string;
	/** Who it is about, when it was opened from a player (#2061). */
	steamId?: string;
	userId: string;
}) {
	const router = useRouter();
	const [form, setForm, clearDraft] = useSessionDraft(
		`titan:player-report-draft:${userId}:${steamId ?? ""}`,
		{
			description: "",
			evidence: "",
			identity: steamId ?? "",
			nickname: "",
		}
	);
	const nickname = name ?? form.nickname;
	const errors = useFormErrors();
	const set = (k: keyof typeof form) => (v: string) => {
		setForm((f) => ({ ...f, [k]: v }));
		errors.clear(`r-${k}`);
	};
	// The same report after a lost answer opens the first one.
	const attempt = useKeptAttempt(
		`titan:player-report-sent:${userId}:${steamId ?? ""}`
	);
	const submit = useSubmit(
		() => {
			const body = {
				description: form.description,
				evidence: form.evidence,
				identity: form.identity,
				nickname: nickname.slice(0, NICKNAME_MAX),
				steamId,
			};
			return attempt.send(body, (init) =>
				api.post<{ number: number }>("/api/support/reports/player", body, init)
			);
		},
		{
			onSuccess: (r) => {
				clearDraft();
				router.push(ticketPath(r.number) as Route);
			},
			success: THANKS,
		}
	);
	return (
		<form
			noValidate
			onSubmit={errors.onSubmit(
				() => submit.mutate(undefined),
				() => ({
					"r-description": needed(form.description),
					"r-evidence": needed(form.evidence),
					"r-identity": needed(form.identity),
					"r-nickname": needed(nickname),
				})
			)}
		>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="r-nickname">Name</FieldLabel>
					<Input
						id="r-nickname"
						maxLength={NICKNAME_MAX}
						onChange={(e) => set("nickname")(e.target.value)}
						placeholder="of the offender(s)"
						readOnly={name !== undefined}
						required
						value={nickname}
						{...errors.invalid("r-nickname")}
					/>
					{errors.error("r-nickname")}
				</Field>
				<Field>
					<FieldLabel htmlFor="r-identity">
						Status output, Steam profiles or Steam IDs
					</FieldLabel>
					<Textarea
						className="text-xs"
						id="r-identity"
						maxLength={8000}
						onChange={(e) => set("identity")(e.target.value)}
						required
						rows={8}
						value={form.identity}
						{...errors.invalid("r-identity")}
					/>
					{errors.error("r-identity")}
					<FieldDescription>
						Type <code>status</code> into your TF2 console. See "Getting the
						offender(s) identity" above.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="r-evidence">Evidence</FieldLabel>
					<Input
						id="r-evidence"
						maxLength={2000}
						onChange={(e) => set("evidence")(e.target.value)}
						placeholder="YouTube, Imgur or Dropbox links"
						required
						value={form.evidence}
						{...errors.invalid("r-evidence")}
					/>
					{errors.error("r-evidence")}
					<FieldDescription>
						Reports without evidence are rejected immediately. Images,
						screenshots and videos only, no demo files.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="r-description">Description</FieldLabel>
					<Textarea
						id="r-description"
						maxLength={8000}
						onChange={(e) => set("description")(e.target.value)}
						placeholder="Explain what the player did in the evidence and which rule(s) were violated."
						required
						rows={6}
						value={form.description}
						{...errors.invalid("r-description")}
					/>
					{errors.error("r-description")}
				</Field>
				<Disclaimer>
					By filing a report, you acknowledge that the information submitted is
					written to the best of your knowledge, and does not contain false or
					misleading information. If you are found to have forced the person you
					reported to do something against the rules, you will receive a severe
					penalty.
				</Disclaimer>
				<div className="flex justify-end">
					<Button busy={submit.isPending} type="submit">
						{submit.isPending ? "Submitting…" : "Submit report"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}

const EMPTY_BUG = { description: "", evidence: "" };

export function BugReportForm({ userId }: { userId: string }) {
	const router = useRouter();
	const [draft, setDraft, clearDraft] = useSessionDraft(
		`titan:bug-report-draft:${userId}`,
		EMPTY_BUG
	);
	const { description, evidence } = draft;
	const errors = useFormErrors();
	const set = (k: keyof typeof EMPTY_BUG) => (v: string) => {
		setDraft((now) => ({ ...now, [k]: v }));
		errors.clear(`b-${k}`);
	};
	const attempt = useKeptAttempt(`titan:bug-report-sent:${userId}`);
	const submit = useSubmit(
		() =>
			attempt.send({ description, evidence }, (init) =>
				api.post<{ number: number }>(
					"/api/support/reports/bug",
					{ description, evidence },
					init
				)
			),
		{
			onSuccess: (r) => {
				clearDraft();
				router.push(ticketPath(r.number) as Route);
			},
			success: THANKS,
		}
	);
	return (
		<form
			noValidate
			onSubmit={errors.onSubmit(
				() => submit.mutate(undefined),
				() => ({
					"b-description": needed(description),
					"b-evidence": needed(evidence),
				})
			)}
		>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="b-evidence">Evidence</FieldLabel>
					<Input
						id="b-evidence"
						maxLength={2000}
						onChange={(e) => set("evidence")(e.target.value)}
						placeholder="YouTube, Imgur or Dropbox links"
						required
						value={evidence}
						{...errors.invalid("b-evidence")}
					/>
					{errors.error("b-evidence")}
					<FieldDescription>
						The evidence should clearly show how the bug or exploit is
						replicated step by step.
					</FieldDescription>
				</Field>
				<Field>
					<FieldLabel htmlFor="b-description">Description</FieldLabel>
					<Textarea
						id="b-description"
						maxLength={8000}
						onChange={(e) => set("description")(e.target.value)}
						placeholder="Give a detailed explanation of the bug, exploit or issue."
						required
						rows={7}
						value={description}
						{...errors.invalid("b-description")}
					/>
					{errors.error("b-description")}
				</Field>
				<Disclaimer>
					By filing a report, you acknowledge that the information submitted is
					written to the best of your knowledge. If you are found to be abusing
					this bug or exploit, or have shared it with other players, you will
					receive a severe penalty despite reporting it.
				</Disclaimer>
				<div className="flex justify-end">
					<Button busy={submit.isPending} type="submit">
						{submit.isPending ? "Submitting…" : "Submit report"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}
