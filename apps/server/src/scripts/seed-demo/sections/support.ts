// Support: tickets with staff replies (open/answered/closed), help center
// categories + articles (approved, pending), reports, staff application,
// sponsorship request, sponsored-server orders and invoices.
import {
	HelpArticleModel,
	HelpCategoryModel,
	StartupOrderModel,
	SupportTicketModel,
} from "@hype/db";

import type { Seeder } from "../context";

const TICKETS: [string, string, string, "open" | "answered" | "closed"][] = [
	["u06", "Missing Items", "Chest items disappeared after a crash", "answered"],
	[
		"u07",
		"Titan Plus Not Assigned",
		"Bought Titan+ but no perks in-game",
		"closed",
	],
	[
		"u08",
		"Mann vs Machine Bug",
		"Wave 5 tank never spawns on Coaltown",
		"open",
	],
	["u09", "Appeal a Ban", "Ban appeal — I was not cheating", "answered"],
	["u10", "Website Bug", "Inventory page is blank on Safari", "open"],
	["u11", "Gems", "Gem exchange order stuck", "closed"],
];

const HELP: [string, string, string[]][] = [
	[
		"Getting started",
		"New to titan.tf? Start here.",
		[
			"How do I link my Steam account?",
			"What is Titan+?",
			"How do credits and gems work?",
		],
	],
	[
		"Store & items",
		"Buying, gifting and using items.",
		["How do I open chests?", "Can I refund an item?"],
	],
	[
		"Rules & reports",
		"Server rules and how to report players.",
		["How do I report a cheater?"],
	],
];

export async function seedSupport(s: Seeder): Promise<void> {
	const admin = s.user("u01");
	const mod = s.user("u03");

	for (const [key, category, subject] of TICKETS) {
		await s.attempt(s.user(key), "POST", "/support/tickets", {
			category,
			message: `${subject}.\n\nSteps: logged in, opened the page, it happened again. Screenshots attached in Discord.`,
			subject,
		});
	}
	const tickets = await SupportTicketModel.find({}).sort({ _id: 1 }).lean();
	for (const [i, ticket] of tickets.entries()) {
		const state = TICKETS[i]?.[3];
		const { number } = ticket as { number?: number };
		const owner = s.user(TICKETS[i]?.[0] ?? "u06");
		if (state === "open" || number === undefined) {
			continue;
		}
		await s.attempt(mod, "POST", `/support/admin/tickets/${number}/replies`, {
			close: false,
			message:
				"Thanks for the report — we're looking into it. Can you share your Steam profile link?",
		});
		await s.attempt(owner, "POST", `/support/tickets/${number}/replies`, {
			message: "Sure, it's on my profile. Thanks!",
		});
		if (state === "closed") {
			await s.attempt(
				admin,
				"POST",
				`/support/admin/tickets/${number}/replies`,
				{
					close: true,
					message: "Fixed and items restored. Closing this ticket.",
				}
			);
		}
	}

	// Help center.
	for (const [i, [name, description]] of HELP.entries()) {
		await s.attempt(admin, "POST", "/support/admin/help/categories", {
			description,
			name,
			priority: 100 - i * 10,
		});
	}
	const categories = await HelpCategoryModel.find({}).lean();
	for (const [name, , titles] of HELP) {
		const category = categories.find(
			(c) => (c as { name?: string }).name === name
		);
		for (const [n, title] of titles.entries()) {
			await s.attempt(admin, "POST", "/support/help/articles", {
				categoryId: category ? String(category._id) : null,
				content: `## ${title}\n\n1. Open the site and sign in with Steam.\n2. Go to **Settings**.\n3. Follow the prompts.\n\nStill stuck? Open a ticket.`,
				featured: n === 0,
				icon: "book",
				title,
			});
		}
	}
	// A user-submitted article waiting for review.
	await s.attempt(s.user("u12"), "POST", "/support/help/articles", {
		categoryId: categories[0] ? String(categories[0]._id) : null,
		content:
			"Bind your canteen to a key and spam it on the tank. Works every time.",
		title: "Pro tips for MvM canteens",
	});
	const articles = await HelpArticleModel.find({}).limit(4).lean();
	for (const [i, article] of articles.entries()) {
		const { number } = article as { number?: number };
		for (const u of s.players.slice(i * 3, i * 3 + 3)) {
			await s.attempt(u, "PUT", `/support/help/articles/${number}/vote`, {
				response: (i % 3) as 0 | 1 | 2,
			});
		}
	}

	// Reports, application, sponsorship.
	await s.attempt(s.user("u13"), "POST", "/support/reports/player", {
		description: "Aimbotting on MvM #1, instant headshots on every robot.",
		evidence: "https://example.com/demo-clip",
		identity: s.user("u33").steamId,
		nickname: "Griefer Gus",
	});
	await s.attempt(s.user("u14"), "POST", "/support/reports/bug", {
		description:
			"The upgrade station refunds the wrong amount after a failed wave.",
		evidence: "Happens every time on mvm_coaltown wave 3.",
	});
	await s.attempt(s.user("u16"), "POST", "/support/sponsorships/youtube", {
		description: "MvM guides channel, 12k subscribers.",
		link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
		youtubeHandle: "@MvMGuides",
	});

	// Sponsored servers: two orders; admin invoices one (paid) and one (unpaid).
	for (const [key, gamemode, plan, slots] of [
		["u06", "Mann vs Machine", "Monthly", 10],
		["u19", "Dodgeball", "Annually", 24],
	] as const) {
		await s.attempt(s.user(key), "POST", "/support/startups/orders", {
			files: "Custom mission pack (link in ticket)",
			gamemode,
			plan,
			region: "Singapore, Singapore",
			settings: "sv_cheats 0\nmp_timelimit 30",
			slots,
		});
	}
	// Orders carry their first invoice (pending payment); the first one is
	// marked paid by root, which activates that sponsored server.
	const invoices = await s.call<{ items?: { number: number }[] }>(
		s.user("root"),
		"GET",
		"/support/admin/startups/invoices"
	);
	const [first] = [...(invoices.items ?? [])].sort(
		(a, b) => a.number - b.number
	);
	if (first) {
		await s.attempt(
			s.user("root"),
			"PATCH",
			`/support/admin/startups/invoices/${first.number}`,
			{
				paidAt: new Date().toISOString(),
				status: "paid",
				txAmount: "25.00 USD",
				txGateway: "Paypal",
				txId: "DEMO-TX-0001",
			}
		);
	}
	// Staff set the paid order up: the sponsor's server goes live.
	const order = await StartupOrderModel.findOne({
		userId: s.user("u06").id,
	}).lean();
	const orderNumber = (order as { number?: number } | null)?.number;
	if (orderNumber !== undefined) {
		await s.attempt(
			s.user("root"),
			"PATCH",
			`/support/admin/startups/servers/${orderNumber}`,
			{
				hostname: "Pyrolysis' MvM | Sponsored by titan.tf",
				ip: "sponsor1.demo.titan.tf:27015",
				status: "active",
			}
		);
	}
}
