import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";

import { HELP_TOPICS } from "./help-topics";

/**
 * The most asked questions, one card a topic. For a finger the title and
 * every question are rows of 44px (in pixels: the page's rem is under 16px on
 * a phone); the title grows into the card's own space, so the card does not
 * get a taller head.
 */
export function TopicCards() {
	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{HELP_TOPICS.map((topic) => (
				<Card key={topic.href} size="sm">
					<CardHeader>
						<CardTitle>
							<Link
								className="pointer-coarse:-my-[10px] pointer-coarse:block pointer-coarse:py-[14px] hover:underline"
								href={topic.href as Route}
							>
								{topic.title}
							</Link>
						</CardTitle>
					</CardHeader>
					<CardContent>
						<ul className="space-y-1.5 pointer-coarse:space-y-0 text-sm">
							{topic.questions.map((question) => (
								<li key={question.number}>
									<Link
										className="pointer-coarse:block pointer-coarse:py-[14px] text-muted-foreground hover:text-foreground"
										href={question.href as Route}
									>
										{question.question}
									</Link>
								</li>
							))}
						</ul>
					</CardContent>
				</Card>
			))}
		</div>
	);
}
