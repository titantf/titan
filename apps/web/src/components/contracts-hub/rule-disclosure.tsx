import Link from "next/link";

import { formatNumber } from "@/lib/format";

import { describeRule } from "./law-words";
import type { HubContract } from "./types";

/**
 * "How this is counted": the Titan Law rule behind every task, module code
 * first, then each parameter in words, with a link to the public module
 * list. This is what a player quotes when a quest looks broken.
 */
export function RuleDisclosure({ contract }: { contract: HubContract }) {
	const score = contract.mode === "score";
	return (
		<div className="bg-tint space-y-3 border-t px-4 py-3 text-xs">
			<ul className="space-y-3">
				{contract.tasks.map((task) => {
					const words = describeRule(task.rule, score ? 1 : task.goal);
					return (
						<li className="space-y-1" key={task.id}>
							<p className="text-sm font-medium">
								{task.label ?? words.sentence}
							</p>
							<p className="text-muted-foreground">
								<span className="bg-tint-strong text-foreground rounded px-1 py-0.5 font-semibold">
									{task.rule.module}
								</span>{" "}
								{task.rule.moduleDescription
									? `${task.rule.moduleDescription}. `
									: ""}
								{score
									? `Each one adds ${formatNumber(task.goal)} CP.`
									: `Goal: ${formatNumber(task.goal)}.`}
							</p>
							<ul className="text-muted-foreground list-disc space-y-0.5 pl-4">
								{words.counted.map((line) => (
									<li key={line}>{line}</li>
								))}
							</ul>
						</li>
					);
				})}
			</ul>
			<p className="text-muted-foreground">
				Progress is counted on the game servers and reaches this page in about
				15 seconds.{" "}
				<Link
					className="text-brand-text font-medium underline-offset-4 hover:underline"
					href="/challenges/law-modules"
				>
					See every module
				</Link>
			</p>
		</div>
	);
}
