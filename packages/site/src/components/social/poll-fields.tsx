"use client";

import {
	POLL_DURATION_OPTIONS,
	POLL_MIN_OPTIONS,
	POLL_OPTION_MAX,
	POLL_QUESTION_MAX,
} from "@hype/contracts/polls";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { type PollDraft, shownOptions } from "./poll-draft";

const POLL_LENGTHS = POLL_DURATION_OPTIONS.map((option) => ({
	label: option.label,
	value: String(option.value),
}));

/**
 * The fields of a poll that is being written, in the New Thread form and in
 * the post composer (#354): the next option shows once the last one is used.
 */
export function PollFields({
	className,
	onChange,
	poll,
}: {
	className?: string;
	onChange: (poll: PollDraft) => void;
	/** With all its option fields (`pollFields`). */
	poll: PollDraft;
}) {
	const { length, options, question } = poll;
	return (
		<div className={cn("space-y-3", className)}>
			<p className="text-muted-foreground text-xs">
				A poll needs at least {POLL_MIN_OPTIONS} options.
			</p>
			<div className="grid gap-3 sm:grid-cols-[1fr_180px]">
				<Input
					aria-label="Poll question"
					maxLength={POLL_QUESTION_MAX}
					onChange={(e) => onChange({ ...poll, question: e.target.value })}
					placeholder="Poll question"
					value={question}
				/>
				<OptionSelect
					aria-label="Poll duration"
					onValueChange={(next) => onChange({ ...poll, length: Number(next) })}
					options={POLL_LENGTHS}
					value={String(length)}
				/>
			</div>
			<div className="grid gap-2 sm:grid-cols-2">
				{options.slice(0, shownOptions(options)).map((value, i) => (
					<Input
						aria-label={`Poll option ${i + 1}`}
						key={`opt-${i.toString()}`}
						maxLength={POLL_OPTION_MAX}
						onChange={(e) =>
							onChange({
								...poll,
								options: options.map((o, j) => (j === i ? e.target.value : o)),
							})
						}
						placeholder={`Option ${i + 1}`}
						value={value}
					/>
				))}
			</div>
		</div>
	);
}
