"use client";

// Answer with a reason, where the thing itself is shown: the buttons are there
// at once, and pressing one opens what it asks below them.
import { STAFF_VOTE_LIMITS } from "@hype/contracts/staff-votes";
import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, type LucideIcon, XIcon } from "lucide-react";
import {
	type FormEvent,
	type ReactNode,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";

import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { draftKey } from "@/lib/form-draft";

const MAX = 1000;
const MIN = STAFF_VOTE_LIMITS.minReason;

export interface AnswerChoice<T extends string> {
	button: string;
	/** Not allowed now; the others still are. */
	disabled?: boolean;
	icon: LucideIcon;
	/** What this answer asks before its reason. */
	questions?: ReactNode;
	/** The questions are answered (true when there are none). */
	ready?: boolean;
	/** What happens after it. */
	says: string;
	/** `main` stands out from the start, `danger` turns red when picked. */
	tone?: "danger" | "main";
	value: T;
}

export interface ChoiceText {
	busy: string;
	/** Who sees the answer, and whether it can change. */
	hint: string;
	/** What the buttons are for, over them. */
	label: string;
	submit: string;
}

export interface ReasonDraft {
	/** Once the answer is sent. */
	clear: () => void;
	onChange: (reason: string) => void;
	value: string;
}

/**
 * The reason of a `ChoiceForm`, kept in this tab: staff leave the page to look
 * something up while they write it. `about` names the case and the question.
 */
export function useReasonDraft(about: string): ReasonDraft {
	const { data: me } = useMe();
	const [{ reason }, setDraft, clear] = useSessionDraft(
		draftKey("staff-reason", me?.user.id, about),
		{ reason: "" }
	);
	return {
		clear,
		onChange: (next) => setDraft({ reason: next }),
		value: reason,
	};
}

function variantOf(tone: "danger" | "main" | undefined, on: boolean) {
	if (on) {
		return tone === "danger" ? "destructive" : "default";
	}
	return "outline";
}

/** Two or three answers, each with a reason. */
export function ChoiceForm<T extends string>({
	choices,
	onAnswer,
	pending,
	reason,
	text,
}: {
	choices: readonly AnswerChoice<T>[];
	onAnswer: (choice: T, reason: string) => void;
	pending: boolean;
	reason: ReasonDraft;
	text: ChoiceText;
}) {
	const id = useId();
	const field = useRef<HTMLTextAreaElement>(null);
	const [picked, setPicked] = useState<T | null>(null);
	const trimmed = reason.value.trim();
	// It can get blocked while the form is open.
	const choice = choices.find((c) => c.value === picked && !c.disabled);
	const value = choice?.value ?? null;
	// The questions come first when there are any.
	const writes = choice !== undefined && !choice.questions;
	useEffect(() => {
		if (value && writes) {
			field.current?.focus();
		}
	}, [value, writes]);
	const ready = choice?.ready !== false && trimmed.length >= MIN;
	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (value && ready) {
			onAnswer(value, trimmed);
		}
	};
	const three = choices.length > 2;
	return (
		<form className="grid min-w-0 gap-3" onSubmit={submit}>
			<p className="font-medium text-sm" id={`${id}-label`}>
				{text.label}
			</p>
			{/* biome-ignore lint/a11y/useSemanticElements: a few buttons, not the fields of a form */}
			<div
				aria-labelledby={`${id}-label`}
				className={cn("grid gap-2", three ? "grid-cols-3" : "grid-cols-2")}
				role="group"
			>
				{choices.map(
					({ button, disabled = false, icon: Icon, tone, value: own }) => (
						<Button
							aria-pressed={value === own}
							className={cn("h-11 sm:h-9", three && "px-1.5")}
							disabled={disabled || pending}
							key={own}
							onClick={() => setPicked(value === own ? null : own)}
							size="lg"
							variant={variantOf(
								tone,
								value === own || (value === null && tone === "main")
							)}
						>
							<Icon aria-hidden />
							{button}
						</Button>
					)
				)}
			</div>
			{choice ? (
				<>
					<p className="text-sm">{choice.says}</p>
					{choice.questions}
					<Field>
						<FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
						<Textarea
							id={`${id}-reason`}
							maxLength={MAX}
							minLength={MIN}
							onChange={(event) => reason.onChange(event.target.value)}
							placeholder="What you checked and why"
							ref={field}
							required
							value={reason.value}
						/>
						<FieldDescription>
							At least {MIN} characters. {text.hint}
						</FieldDescription>
					</Field>
					<Button
						busy={pending}
						className="h-11 sm:h-9"
						disabled={!ready}
						size="lg"
						type="submit"
					>
						{pending ? text.busy : text.submit}
					</Button>
				</>
			) : null}
		</form>
	);
}

export type Answer = "accept" | "decline";

export interface AnswerText extends ChoiceText {
	/** What happens after "Accept". */
	accept: string;
	/** What happens after "Decline". */
	decline: string;
}

/** Accept or decline. */
export function AnswerForm({
	blocked,
	onAnswer,
	pending,
	reason,
	text,
}: {
	/** Why it can't be accepted now; it can still be declined. */
	blocked: string | null;
	onAnswer: (choice: Answer, reason: string) => void;
	pending: boolean;
	reason: ReasonDraft;
	text: AnswerText;
}) {
	return (
		<ChoiceForm<Answer>
			choices={[
				{
					button: "Accept",
					disabled: blocked !== null,
					icon: CheckIcon,
					says: text.accept,
					tone: "main",
					value: "accept",
				},
				{
					button: "Decline",
					icon: XIcon,
					says: text.decline,
					tone: "danger",
					value: "decline",
				},
			]}
			onAnswer={onAnswer}
			pending={pending}
			reason={reason}
			text={text}
		/>
	);
}
