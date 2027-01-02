"use client";

import {
	APPLICATION_QUESTIONS,
	APPLICATION_REQUIREMENTS,
	asksAvailability,
	type Question,
} from "@hype/contracts/staff-application-questions";
import {
	isCandidatePosition,
	PITCH_MAX,
	type StaffPosition,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import type {
	DryRunResult,
	Eligibility,
	ViewAs,
} from "@hype/contracts/staff-eligibility";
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

import { DateField } from "@/components/core/date-field";
import { ticketPath } from "@/components/support/format";
import { useSubmit } from "@/components/support/use-submit";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useKeptAttempt } from "@/hooks/use-kept-attempt";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { applicationProblems } from "./application-checks";
import { useApplicationDraft } from "./use-application-draft";

const INPUT_TYPE: Record<Exclude<Question["kind"], "date">, string> = {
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

const submitLabel = (preview: boolean, pending: boolean) => {
	if (preview) {
		return pending ? "Checking…" : "Dry run (nothing is sent)";
	}
	return pending ? "Submitting…" : "Submit application";
};

const STARTS_WITH_VOWEL = /^[aeiou]/i;

/** "a moderator", "an admin", "a hero". */
const withArticle = (title: string) =>
	`${STARTS_WITH_VOWEL.test(title) ? "an" : "a"} ${title.toLowerCase()}`;

/** Questions the server can answer from the account (#500). */
function knownAnswers(
	position: StaffPosition,
	known: Eligibility["known"] | undefined
): Record<string, string> {
	const asked = new Set(
		APPLICATION_QUESTIONS[position].flatMap((s) =>
			s.questions.map((q) => q.key)
		)
	);
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(known ?? {})) {
		if (v && asked.has(k)) {
			out[k] = v;
		}
	}
	return out;
}

export function StaffApplicationForm({
	eligibility,
	position,
	preview,
	steamId,
	title,
	userId,
}: {
	/** Null when the checklist could not load; the server still checks. */
	eligibility: Eligibility | null;
	position: StaffPosition;
	/** Staff preview (#1360): submit is a dry run that stores nothing. */
	preview: { view: ViewAs | null } | null;
	steamId: string | null;
	title: string;
	/** Whose saved answers these are; empty when nobody is signed in. */
	userId: string;
}) {
	const router = useRouter();
	const [values, setValues, clearDraft] = useApplicationDraft(
		userId,
		position,
		knownAnswers(position, eligibility?.known)
	);
	const form = useFormErrors();
	const english = Number(values.english ?? 50);
	const setEnglish = (n: number) =>
		setValues((s) => ({ ...s, english: String(n) }));
	const listed = values.listed !== "no";
	const setListed = (v: boolean) => {
		setValues((s) => ({ ...s, listed: v ? "yes" : "no" }));
		// The pitch goes with it, so nothing may still ask for it.
		form.clear("app-pitch");
	};
	const pitch = values.pitch ?? "";
	const setPitch = (v: string) => setValues((s) => ({ ...s, pitch: v }));
	const requirements = APPLICATION_REQUIREMENTS[position];
	const set = (k: string, v: string) => setValues((s) => ({ ...s, [k]: v }));
	/** Ticks are kept in the draft too; `answers` never sends them. */
	const ticked = (k: string) => values[`req:${k}`] === "yes";
	/** Unknown (checklist failed to load) counts as eligible: the server decides. */
	const eligible = eligibility?.eligible ?? true;
	const availability = asksAvailability(position);
	/** Card designers have no public pitch: staff judge the art. */
	const candidacy = isCandidatePosition(position);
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
	const body = () => ({
		...answers(),
		...(availability ? { english } : {}),
		listed: candidacy && listed,
		pitch: candidacy ? pitch : "",
		requirements: Object.fromEntries(requirements.map(([k]) => [k, true])),
	});
	// Sent again after a lost answer it opens the first application (#5333).
	const attempt = useKeptAttempt(`titan:apply-sent:${userId}:${position}`);
	const submit = useSubmit(
		() => {
			const sent = body();
			return attempt.send(sent, (init) =>
				api.post<{ candidateId: string | null; number: number }>(
					`/api/support/applications/${position}`,
					sent,
					init
				)
			);
		},
		{
			onSuccess: (r) => {
				clearDraft();
				router.push(
					(r.candidateId
						? `/apply/candidates/${r.candidateId}`
						: ticketPath(r.number)) as Route
				);
			},
			success: "Your application has been submitted. Good luck!",
		}
	);
	const dryRun = useSubmit(
		() =>
			api.post<DryRunResult>(
				`/api/support/applications/${position}/dry-run${preview?.view ? `?view=${preview.view}` : ""}`,
				body()
			),
		{
			onSuccess: (r) => {
				if (r.block) {
					toast.warning(`Dry run: the server would refuse this. ${r.block}`);
					return;
				}
				toast.success(
					"Dry run passed: the server would accept this application. Nothing was saved."
				);
			},
		}
	);
	const pending = submit.isPending || dryRun.isPending;

	const render = (q: Question) => {
		const id = `app-${q.key}`;
		const common = {
			id,
			placeholder: q.placeholder,
			required: !q.optional,
			value: values[q.key] ?? "",
			...form.invalid(id),
		};
		const change = (value: string) => {
			set(q.key, value);
			form.clear(id);
		};
		return (
			<Field key={q.key}>
				<FieldLabel htmlFor={id}>{q.label}</FieldLabel>
				{q.kind === "date" ? (
					<DateField {...common} kind="date" onChange={change} />
				) : null}
				{q.kind === "text" ? (
					<Textarea
						{...common}
						maxLength={q.max ?? 8000}
						onChange={(e) => change(e.target.value)}
						rows={q.optional ? 3 : 5}
					/>
				) : null}
				{q.kind === "date" || q.kind === "text" ? null : (
					<Input
						{...common}
						maxLength={q.kind === "line" ? (q.max ?? 300) : undefined}
						onChange={(e) => change(e.target.value)}
						type={INPUT_TYPE[q.kind]}
					/>
				)}
				{form.error(id)}
			</Field>
		);
	};

	const time = (label: string, key: string) => {
		const id = `app-${key}`;
		return (
			<DateField
				aria-label={label}
				id={id}
				kind="time"
				onChange={(typed) => {
					set(key, typed);
					form.clear(id);
				}}
				required
				value={values[key] ?? ""}
				{...form.invalid(id)}
			/>
		);
	};

	const timeRange = (label: string, from: string, to: string) => (
		<Field>
			<FieldLabel>{label}</FieldLabel>
			<div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
				{time(`${label} from`, from)}
				<span className="whitespace-nowrap text-muted-foreground text-sm">
					to
				</span>
				{time(`${label} to`, to)}
				<div className="col-start-1 empty:hidden">
					{form.error(`app-${from}`)}
				</div>
				<div className="col-start-3 empty:hidden">
					{form.error(`app-${to}`)}
				</div>
			</div>
		</Field>
	);

	return (
		<form
			className="space-y-8"
			noValidate
			onSubmit={form.onSubmit(
				() => (preview ? dryRun : submit).mutate(undefined),
				() => applicationProblems(position, values)
			)}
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
						{requirements.map(([key, label]) => {
							const id = `req-${key}`;
							return (
								<div className="space-y-1" key={key}>
									<Field orientation="horizontal">
										<Checkbox
											checked={ticked(key)}
											id={id}
											onCheckedChange={(v) => {
												set(`req:${key}`, v === true ? "yes" : "no");
												form.clear(id);
											}}
											{...form.invalid(id)}
										/>
										<FieldLabel className="font-normal" htmlFor={id}>
											{label}
										</FieldLabel>
									</Field>
									{form.error(id)}
								</div>
							);
						})}
					</FieldGroup>
				</FieldSet>
			) : null}

			{candidacy ? (
				// Not on the fieldset: browsers put its legend on the edge.
				<div className="rounded-2xl bg-tint p-4 sm:p-5">
					<FieldSet>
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
										onChange={(e) => {
											setPitch(e.target.value);
											form.clear("app-pitch");
										}}
										placeholder={`Who you are, where you play, and what you'd do as ${withArticle(title)}.`}
										required
										rows={4}
										value={pitch}
										{...form.invalid("app-pitch")}
									/>
									{form.error("app-pitch")}
									<FieldDescription>
										{pitch.length}/{PITCH_MAX}. No contact details: this is
										public.
									</FieldDescription>
								</Field>
							) : null}
						</FieldGroup>
					</FieldSet>
				</div>
			) : null}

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
										thumbLabel="Your English, spoken and written"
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
				{candidacy ? (
					<p>
						By submitting, I confirm this application is true to the best of my
						knowledge and has no false or misleading information. I have read
						what {withArticle(title)} is responsible for, I will commit to what
						I say, and I follow the moderation policies.
					</p>
				) : (
					<p>
						By submitting, I confirm this application is true to the best of my
						knowledge and the art I link is my own. Staff reply in your
						application's ticket; if they accept it, the brief for your card
						follows there.
					</p>
				)}
				<p>
					<strong className="text-foreground">
						All fields are required unless stated otherwise.
					</strong>
				</p>
			</div>
			{form.summary()}
			<div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end">
				{eligible ? null : (
					<p className="text-muted-foreground text-sm sm:mr-auto">
						Meet every requirement at the top to submit.
					</p>
				)}
				<Button busy={pending} disabled={!eligible} type="submit">
					{submitLabel(Boolean(preview), pending)}
				</Button>
			</div>
		</form>
	);
}
