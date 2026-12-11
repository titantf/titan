"use client";

import type { Question } from "@hype/contracts/staff-application-questions";
import {
	APPLICATION_QUESTIONS,
	APPLICATION_REQUIREMENTS,
	asksAvailability,
} from "@hype/contracts/staff-application-questions";
import type { StaffPosition } from "@hype/contracts/staff-applications";
import { PITCH_MAX, SUPPORT_RULES } from "@hype/contracts/staff-applications";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Slider } from "@hype/ui/components/slider";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSubmit } from "@/components/support/use-submit";
import { api } from "@/lib/api-client";

const INPUT_TYPE: Record<Question["kind"], string> = {
	date: "date",
	email: "email",
	line: "text",
	text: "text",
	url: "url",
};

/** Field names of the English rating and free times in the request body. */
const AVAILABILITY_KEYS = [
	"weekdays",
	"stopWeekdays",
	"weekends",
	"stopWeekends",
] as const;

const STARTS_WITH_VOWEL = /^[aeiou]/iu;

/** "a moderator", "an admin", "a hero". */
const withArticle = (title: string) =>
	`${STARTS_WITH_VOWEL.test(title) ? "an" : "a"} ${title.toLowerCase()}`;

export function StaffApplicationForm({
	position,
	steamId,
	title,
}: {
	position: StaffPosition;
	steamId: string | null;
	title: string;
}) {
	const router = useRouter();
	const [values, setValues] = useState<Record<string, string>>({});
	const [english, setEnglish] = useState(50);
	const [reqs, setReqs] = useState<Record<string, boolean>>({});
	const [listed, setListed] = useState(true);
	const [pitch, setPitch] = useState("");
	const requirements = APPLICATION_REQUIREMENTS[position];
	const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));
	const allReqs = requirements.every(([k]) => reqs[k]);
	const availability = asksAvailability(position);
	/** Only the answers this position's form asks for. */
	const answers = () => {
		const keys = new Set<string>(
			APPLICATION_QUESTIONS[position].flatMap((s) =>
				s.questions.map((q) => q.key)
			)
		);
		if (availability) {
			for (const k of AVAILABILITY_KEYS) {
				keys.add(k);
			}
		}
		return Object.fromEntries(
			Object.entries(values).filter(([k]) => keys.has(k))
		);
	};
	const submit = useSubmit(
		() =>
			api.post<{ candidateId: string | null; number: number }>(
				`/api/support/applications/${position}`,
				{
					...answers(),
					...(availability ? { english } : {}),
					listed,
					pitch,
					requirements: Object.fromEntries(
						requirements.map(([k]) => [k, true])
					),
				}
			),
		{
			onSuccess: (r) =>
				router.push(
					(r.candidateId
						? `/apply/candidates/${r.candidateId}`
						: "/apply") as Route
				),
			success: "Your application has been submitted. Good luck!",
		}
	);

	const render = (q: Question) => {
		const id = `app-${q.key}`;
		const common = {
			id,
			onChange: (e: { target: { value: string } }) =>
				set(q.key, e.target.value),
			placeholder: q.placeholder,
			required: !q.optional,
			value: values[q.key] ?? "",
		};
		return (
			<Field key={q.key}>
				<FieldLabel htmlFor={id}>{q.label}</FieldLabel>
				{q.kind === "text" ? (
					<Textarea
						{...common}
						maxLength={q.max ?? 8000}
						rows={q.optional ? 3 : 5}
					/>
				) : (
					<Input
						{...common}
						maxLength={q.kind === "line" ? (q.max ?? 300) : undefined}
						type={INPUT_TYPE[q.kind]}
					/>
				)}
			</Field>
		);
	};

	const timeRange = (label: string, from: string, to: string) => (
		<Field>
			<FieldLabel>{label}</FieldLabel>
			<div className="flex items-center gap-2">
				<Input
					aria-label={`${label} from`}
					onChange={(e) => set(from, e.target.value)}
					required
					type="time"
					value={values[from] ?? ""}
				/>
				<span className="text-muted-foreground text-sm">to</span>
				<Input
					aria-label={`${label} to`}
					onChange={(e) => set(to, e.target.value)}
					required
					type="time"
					value={values[to] ?? ""}
				/>
			</div>
		</Field>
	);

	return (
		<form
			className="space-y-8"
			onSubmit={(e) => {
				e.preventDefault();
				submit.mutate(undefined);
			}}
		>
			{requirements.length > 0 ? (
				<FieldSet>
					<FieldLegend>Requirements</FieldLegend>
					<FieldDescription>
						{requirements.length === 1
							? "Tick it to apply."
							: "Tick all of them to apply."}
					</FieldDescription>
					<FieldGroup className="gap-3">
						{requirements.map(([key, label]) => (
							<Field key={key} orientation="horizontal">
								<Checkbox
									checked={reqs[key] ?? false}
									id={`req-${key}`}
									onCheckedChange={(v) =>
										setReqs((r) => ({ ...r, [key]: v === true }))
									}
								/>
								<FieldLabel className="font-normal" htmlFor={`req-${key}`}>
									{label}
								</FieldLabel>
							</Field>
						))}
					</FieldGroup>
				</FieldSet>
			) : null}

			<FieldSet className="rounded-2xl bg-tint p-4 sm:p-5">
				<FieldLegend>Your public pitch</FieldLegend>
				<FieldDescription>
					Players read this on the candidates board and can back you for{" "}
					{SUPPORT_RULES.windowDays} days. Everything below it stays private
					between you and staff.
				</FieldDescription>
				<FieldGroup>
					<Field orientation="horizontal">
						<Switch
							checked={listed}
							id="app-listed"
							onCheckedChange={(v) => setListed(v === true)}
						/>
						<FieldLabel className="font-normal" htmlFor="app-listed">
							List me on the candidates board
						</FieldLabel>
					</Field>
					{listed ? (
						<Field>
							<FieldLabel htmlFor="app-pitch">
								Why should players back you?
							</FieldLabel>
							<Textarea
								id="app-pitch"
								maxLength={PITCH_MAX}
								onChange={(e) => setPitch(e.target.value)}
								placeholder={`Who you are, where you play, and what you'd do as ${withArticle(title)}.`}
								required
								rows={4}
								value={pitch}
							/>
							<FieldDescription>
								{pitch.length}/{PITCH_MAX}. No contact details: this is public.
							</FieldDescription>
						</Field>
					) : null}
				</FieldGroup>
			</FieldSet>

			{APPLICATION_QUESTIONS[position].map((section) => (
				<FieldSet key={section.title}>
					<FieldLegend>{section.title}</FieldLegend>
					<FieldGroup>
						{section.title === "General" ? (
							<Field>
								<FieldLabel>Steam ID</FieldLabel>
								<Input aria-label="Steam ID" disabled value={steamId ?? ""} />
							</Field>
						) : null}
						{section.questions.map(render)}
						{section.extras === "availability" ? (
							<>
								<Field>
									<FieldLabel>
										Rate your English, spoken and written ({english}/100)
									</FieldLabel>
									<Slider
										max={100}
										min={0}
										onValueChange={(v) =>
											setEnglish(Array.isArray(v) ? (v[0] ?? 0) : (v as number))
										}
										value={[english]}
									/>
								</Field>
								{timeRange(
									"When are you free on weekdays?",
									"weekdays",
									"stopWeekdays"
								)}
								{timeRange(
									"When are you free on weekends?",
									"weekends",
									"stopWeekends"
								)}
							</>
						) : null}
					</FieldGroup>
				</FieldSet>
			))}

			<div className="space-y-3 rounded-2xl bg-tint p-4 text-muted-foreground text-sm">
				<p className="font-medium text-foreground">Submission</p>
				<p>
					By submitting, I confirm this application is true to the best of my
					knowledge and has no false or misleading information. I have read what{" "}
					{withArticle(title)} is responsible for, I will commit to what I say,
					and I follow the moderation policies.
				</p>
				<p>
					<strong className="text-foreground">
						All fields are required unless stated otherwise.
					</strong>
				</p>
			</div>
			<div className="flex justify-end">
				<Button disabled={!allReqs || submit.isPending} type="submit">
					{submit.isPending ? "Submitting…" : "Submit application"}
				</Button>
			</div>
		</form>
	);
}
