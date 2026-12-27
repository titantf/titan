import {
	ChevronDownIcon,
	FootprintsIcon,
	type LucideIcon,
	SearchIcon,
	TrophyIcon,
} from "lucide-react";

import { huntRules } from "./hunt-words";

const STEPS: readonly { Icon: LucideIcon; text: string; title: string }[] = [
	{
		Icon: SearchIcon,
		text: "They show up on this page: the game mode, the map, then the area.",
		title: "Follow the clues",
	},
	{
		Icon: FootprintsIcon,
		text: "Touch it on the server and it is yours. There is only one of each.",
		title: "Walk into the card",
	},
	{
		Icon: TrophyIcon,
		text: "All nine win at once. When the time is up, the most cards win.",
		title: "Hold all nine, or the most",
	},
];

/** How to play in three steps, and all the rules for who wants them. */
export function HuntSteps({ returnDays }: { returnDays: number | null }) {
	return (
		<section aria-labelledby="hunt-rules" className="space-y-4">
			<h2
				className="font-display font-extrabold text-2xl uppercase leading-none"
				id="hunt-rules"
			>
				How it works
			</h2>
			<ol className="grid gap-x-8 gap-y-4 md:grid-cols-3">
				{STEPS.map(({ Icon, text, title }) => (
					<li className="flex items-start gap-3" key={title}>
						<Icon
							aria-hidden="true"
							className="mt-0.5 size-6 shrink-0 text-muted-foreground"
						/>
						<div className="min-w-0 text-sm">
							<h3 className="font-semibold text-base">{title}</h3>
							<p className="text-pretty text-muted-foreground">{text}</p>
						</div>
					</li>
				))}
			</ol>
			<details className="group motion-details">
				<summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md font-semibold text-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
					<ChevronDownIcon
						aria-hidden="true"
						className="motion-chevron size-4"
					/>
					All the rules
				</summary>
				<ul className="max-w-prose list-disc space-y-2 pt-1 pl-5 text-sm">
					{huntRules(returnDays).map((rule) => (
						<li className="text-pretty" key={rule}>
							{rule}
						</li>
					))}
				</ul>
			</details>
		</section>
	);
}
