import type { StartupMeta } from "@hype/contracts/support";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@hype/ui/components/accordion";
import Link from "next/link";
import type { ReactNode } from "react";
import { pricesSentence } from "./sponsored-price";

const COST_QUESTION = "How much does it cost?";

/** Sponsored servers FAQ (legacy external/accounts/src/html/faq.php). */
const SECTIONS: { title: string; items: [string, ReactNode][] }[] = [
	{
		items: [
			[
				"What are sponsored servers?",
				"Due to the lack of funds to host new servers and the low stability of player population for new servers, new gamemodes never got the light they deserve. This programme incubates new servers into our network using crowd funds.",
			],
			[
				"Do I need to have technical knowledge?",
				"No. The server is fully managed by us. You do not need any knowledge of setting up or running servers, nor of coding gamemodes.",
			],
			[
				"What benefits do I receive?",
				<>
					<p>
						A permanent 5X XP boost while playing on your sponsored servers.
						Your name is featured on the server list (sponsor avatar), the
						server name, the today menu, a pink sponsor tag and a chat
						advertisement every 2 minutes. You can request gameplay
						modifications such as maps, bosses and custom edits.
					</p>
					<p>
						Each monthly payment includes 1X Titan+ Gift Pass per server, which
						you can use yourself or gift to someone else.
					</p>
				</>,
			],
			[
				"How do I get a sponsored server?",
				<>
					Place an{" "}
					<Link className="underline" href="/servers/sponsored/order">
						order
					</Link>{" "}
					with the gamemode and region, then pay via PayPal (USD) or Steam trade
					offer (keys). The order is cancelled if you do not pay within 10 days.
				</>,
			],
			[
				"Will the server be set up instantly?",
				"No. Setup is manual and may take up to 1 week depending on the region and the amount of files to upload. It usually takes less than 3 days.",
			],
			[
				"Will you take over the server costs instead?",
				"When you cancel, we review the player population and decide whether we take over the funding. If not, the server is removed. If we keep it running, you stop receiving sponsored perks for that server.",
			],
		],
		title: "General",
	},
	{
		items: [
			[
				"What gamemodes can be hosted?",
				"The gamemode must already exist with an accessible codebase (open-source or private, as long as you can provide the plugin and assets). Our private plugins such as x100, x1000, Zombie Mod, Zombie Survival and Attack on Teufort are allowed.",
			],
			[
				"What regions are available?",
				<>
					See the list on the{" "}
					<Link className="underline" href="/servers/sponsored/order">
						order
					</Link>{" "}
					page. Missing a region? Open a{" "}
					<Link className="underline" href="/tickets/new">
						support ticket
					</Link>
					.
				</>,
			],
			[
				"Do more player slots cost more?",
				"No. The number of player slots does not affect the price. We support up to 32 players on PvP gamemodes and up to 10 on MvM.",
			],
			[
				"Do I own the server? Do I get backend access or admin privileges?",
				"No. The server still belongs to the network; you fund it and decide on the gamemode and maps. Backend access and moderation stay with our staff. Request changes through a support ticket.",
			],
			[
				"I want to change my server region or gamemode",
				"After deployment, a region change or a complete gamemode change is free. The IP changes on a region change. Modifications to an existing gamemode are free too.",
			],
		],
		title: "Modifications",
	},
	{
		items: [
			[
				COST_QUESTION,
				"The price is the monthly cost of the hosting plan the server runs on.",
			],
			[
				"When and how do I make my next payment?",
				"The billing date lands on the same day of your order date each period. A server ordered before 30 December 2026 keeps the dates on its server page. An invoice is issued 10 days before it is due: pay it via PayPal (USD) or Steam trade offer (keys), ideally at least 5 days before the billing date. Include the invoice number with your payment.",
			],
			[
				"What happens if I do not pay on time?",
				"Unpaid invoices expire 10 days after they are issued and the server is removed. Contact support if you need a short delay.",
			],
			[
				"What if I decide to cancel?",
				"Cancel from your server page in advance. Cancelling is important when you have more than one server so we know which one you are keeping. You can undo a cancellation until the next invoice expires.",
			],
			[
				"Why pay USD instead of keys?",
				"Key prices are worked out from the current key price and rounded up to a whole key, so paying in USD via PayPal can be a little cheaper.",
			],
		],
		title: "Billing",
	},
];

function Answer({ value }: { value: ReactNode }) {
	if (typeof value === "string") {
		return <p>{value}</p>;
	}
	return <>{value}</>;
}

/** Live prices (GET /api/support/startups/meta, #672); null when they are down. */
export function SponsoredFaq({ meta }: { meta: StartupMeta | null }) {
	const cost = `${pricesSentence(meta)} There are no processing fees; the price covers server operating costs.`;
	return (
		<div className="space-y-6">
			{SECTIONS.map((s) => (
				<section className="space-y-2" key={s.title}>
					<h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
						{s.title}
					</h3>
					<Accordion className="rounded-2xl bg-card px-4">
						{s.items.map(([q, a]) => (
							<AccordionItem key={q} value={q}>
								<AccordionTrigger>{q}</AccordionTrigger>
								<AccordionContent className="space-y-2 text-muted-foreground">
									<Answer value={q === COST_QUESTION ? cost : a} />
								</AccordionContent>
							</AccordionItem>
						))}
					</Accordion>
				</section>
			))}
		</div>
	);
}
