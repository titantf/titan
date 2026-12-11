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
import { useState } from "react";

import { api } from "@/lib/api-client";

import { useSubmit } from "./use-submit";

const THANKS =
	"Thank you for making the servers a better place to play. We will get back to you as soon as we review the report.";

function Disclaimer({ children }: { children: string }) {
	return (
		<div className="bg-tint text-muted-foreground rounded-xl p-3 text-xs">
			<p className="text-foreground mb-1 font-medium">Submission</p>
			{children}
		</div>
	);
}

export function PlayerReportForm() {
	const router = useRouter();
	const [form, setForm] = useState({
		description: "",
		evidence: "",
		identity: "",
		nickname: "",
	});
	const set = (k: keyof typeof form) => (v: string) =>
		setForm((f) => ({ ...f, [k]: v }));
	const submit = useSubmit(
		() => api.post<{ number: number }>("/api/support/reports/player", form),
		{
			onSuccess: () => router.push("/support/report" as Route),
			success: THANKS,
		}
	);
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				submit.mutate(undefined);
			}}
		>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="r-nickname">Name</FieldLabel>
					<Input
						id="r-nickname"
						maxLength={100}
						onChange={(e) => set("nickname")(e.target.value)}
						placeholder="of the offender(s)"
						required
						value={form.nickname}
					/>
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
					/>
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
						placeholder="Links to YouTube videos, imgur, Dropbox…"
						required
						value={form.evidence}
					/>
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
					/>
				</Field>
				<Disclaimer>
					By filing a report, you acknowledge that the information submitted is
					written to the best of your knowledge, and does not contain false or
					misleading information. If you are found to have forced the person you
					reported to do something against the rules, you will receive a severe
					penalty.
				</Disclaimer>
				<div className="flex justify-end">
					<Button disabled={submit.isPending} type="submit">
						{submit.isPending ? "Submitting…" : "Submit report"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}

export function BugReportForm() {
	const router = useRouter();
	const [evidence, setEvidence] = useState("");
	const [description, setDescription] = useState("");
	const submit = useSubmit(
		() =>
			api.post<{ number: number }>("/api/support/reports/bug", {
				description,
				evidence,
			}),
		{
			onSuccess: () => router.push("/support/report" as Route),
			success: THANKS,
		}
	);
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				submit.mutate(undefined);
			}}
		>
			<FieldGroup>
				<Field>
					<FieldLabel htmlFor="b-evidence">Evidence</FieldLabel>
					<Input
						id="b-evidence"
						maxLength={2000}
						onChange={(e) => setEvidence(e.target.value)}
						placeholder="Links to YouTube videos, imgur, Dropbox…"
						required
						value={evidence}
					/>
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
						onChange={(e) => setDescription(e.target.value)}
						placeholder="Give a detailed explanation of the bug, exploit or issue."
						required
						rows={7}
						value={description}
					/>
				</Field>
				<Disclaimer>
					By filing a report, you acknowledge that the information submitted is
					written to the best of your knowledge. If you are found to be abusing
					this bug or exploit, or have shared it with other players, you will
					receive a severe penalty despite reporting it.
				</Disclaimer>
				<div className="flex justify-end">
					<Button disabled={submit.isPending} type="submit">
						{submit.isPending ? "Submitting…" : "Submit report"}
					</Button>
				</div>
			</FieldGroup>
		</form>
	);
}
