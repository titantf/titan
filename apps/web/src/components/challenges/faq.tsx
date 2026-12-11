import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@hype/ui/components/accordion";
import type { Route } from "next";
import Link from "next/link";

const FAQ = [
	{
		a: "The servers and this website sync once every minute. It will therefore take up to 1 minute for your updated progress to be reflected here and vice-versa.",
		q: "My challenges aren't showing any new progress here!",
	},
	{
		a: "They are either bugged or the server has not been synced yet. The servers and this website sync once every minute. You can also perform a force sync through the !challenges menu while in-game. If you still do not see your challenges being tracked, please report it as a bug.",
		q: "I have activated a few challenges, but they aren't tracking!",
		report: true,
	},
	{
		a: "Our servers have to track each individual challenge that is active for each individual player. We are unable to track an infinite amount of challenges at this time but a future proof solution is being worked on.",
		q: "Why is there a limit on the number of challenges I can have active?",
	},
	{
		a: "An event code grants you limited time event challenges hosted by moderators. You can receive an event code from joining an event hosted by our moderators. Join our Steam group to receive a notification when an event is happening.",
		q: "What is an event code, and where can I get one?",
	},
	{
		a: 'No. Your challenge set will go to the "Disabled" pool, with your progress saved. You can then re-activate it another time and continue progressing through those challenges from where you left off.',
		q: "Does my existing progress reset if I disable a challenge set?",
	},
];

export function ChallengesFaq() {
	return (
		<Accordion className="rounded-lg border">
			{FAQ.map((item) => (
				<AccordionItem key={item.q} value={item.q}>
					<AccordionTrigger className="px-4">{item.q}</AccordionTrigger>
					<AccordionContent className="text-muted-foreground space-y-2 px-4">
						<p>{item.a}</p>
						{/* biome-ignore lint/suspicious/noUnnecessaryConditions: only some FAQ entries carry report */}
						{item.report ? (
							<Link className="underline" href={"/support" as Route}>
								Open the reporting tool
							</Link>
						) : null}
					</AccordionContent>
				</AccordionItem>
			))}
		</Accordion>
	);
}
