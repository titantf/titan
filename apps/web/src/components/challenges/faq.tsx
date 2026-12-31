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
		a: "No. Every live campaign starts on its own and counts while you play on our servers. A few packs are unlocked with gems first: the battle pass packs, and the newest weekly packs until their free day. Event campaigns start once you redeem their event code.",
		q: "Do I need to start a campaign?",
	},
	{
		a: "Progress updates on its own. New progress can take up to a minute to show here.",
		q: "My campaign isn't showing any new progress here!",
	},
	{
		a: "Check the step's rules first: some steps only count on certain maps, modes or classes, or once an earlier campaign is done. Progress updates on its own and can take up to a minute to show here. If a step still does not count, please report it as a bug.",
		q: "A step isn't tracking!",
		report: true,
	},
	{
		a: "An event code unlocks a limited-time event campaign hosted by moderators. You can receive an event code from joining an event hosted by our moderators. Join our Steam group to receive a notification when an event is happening.",
		q: "What is an event code, and where can I get one?",
	},
	{
		a: "No. Campaign steps and bonuses pay the XP they show. Only a rebirth and a Double XP code make it more. The XP you earn by playing keeps all its boosts.",
		q: "Do XP boosts count for campaign rewards?",
	},
	{
		a: "No. Progress you made on a campaign stays with it.",
		q: "Does my existing progress reset?",
	},
];

export function ChallengesFaq() {
	return (
		<Accordion className="rounded-2xl bg-card">
			{FAQ.map((item) => (
				<AccordionItem key={item.q} value={item.q}>
					<AccordionTrigger className="px-4">{item.q}</AccordionTrigger>
					<AccordionContent className="space-y-2 px-4 text-muted-foreground">
						<p>{item.a}</p>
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
