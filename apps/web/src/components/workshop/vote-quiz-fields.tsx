"use client";

import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";

/** The quiz in the vote form (#394): its correct answer and, for root, a reward. */
export function VoteQuizFields({
	canSetReward,
	correct,
	onCorrect,
	onReward,
	options,
	reward,
	saved,
}: {
	canSetReward: boolean;
	/** The picked row of `options`; null for none. */
	correct: number | null;
	onCorrect: (row: number) => void;
	onReward: (reward: string) => void;
	options: readonly string[];
	reward: string;
	/** The vote already has an answer, which the API does not tell. */
	saved: boolean;
}) {
	const rows = options
		.map((text, row) => ({ row, text: text.trim() }))
		.filter(({ text }) => text);
	return (
		<>
			<div className="grid gap-2">
				<span
					className="font-medium text-sm leading-none"
					id="vote-quiz-answer"
				>
					Correct answer
				</span>
				<p className="text-muted-foreground text-xs">
					{saved
						? "Your answer is saved and stays hidden until the vote is over. Pick one here to replace it. If you change the options, pick it again."
						: "Nobody can see it until the vote is over. It cannot change after the first vote."}
				</p>
				{rows.length > 0 ? (
					<RadioGroup
						aria-labelledby="vote-quiz-answer"
						className="gap-2"
						onValueChange={(next) => onCorrect(Number(next))}
						value={correct === null ? "" : String(correct)}
					>
						{rows.map(({ row, text }) => (
							<Label
								className="flex items-center gap-3 rounded-lg bg-tint p-3 font-normal"
								htmlFor={`vote-quiz-${row}`}
								key={row}
							>
								<RadioGroupItem id={`vote-quiz-${row}`} value={String(row)} />
								<span className="min-w-0 break-words">{text}</span>
							</Label>
						))}
					</RadioGroup>
				) : (
					<p className="text-muted-foreground text-sm">
						Write the options first.
					</p>
				)}
			</div>
			{canSetReward ? (
				<div className="grid gap-2">
					<Label htmlFor="vote-quiz-reward">
						Reward for the correct answer ($)
					</Label>
					<Input
						id="vote-quiz-reward"
						min="0"
						onChange={(e) => onReward(e.target.value)}
						step="0.01"
						type="number"
						value={reward}
					/>
				</div>
			) : null}
		</>
	);
}
