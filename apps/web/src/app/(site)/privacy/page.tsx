import type { Metadata } from "next";
import Link from "next/link";

import {
	type LegalDocSection,
	LegalDocument,
	LegalEntityLine,
	LegalTable,
	MailLink,
	PRIVACY_EMAIL,
} from "@/components/core/legal-document";
import { pageMetadata } from "@/lib/seo";
import { COOKIE_ROWS } from "./cookie-rows";
import { EXTENSION_SECTION } from "./extension-section";
import { RETENTION_ROWS } from "./retention-rows";

export const metadata: Metadata = pageMetadata({
	description:
		"What Titan stores about you, why, for how long, who else receives it, the cookies we set and what you can do about it.",
	path: "/privacy",
	title: "Privacy Policy",
});

const SECTIONS: LegalDocSection[] = [
	{
		body: (
			<>
				<p>
					<LegalEntityLine />. It is responsible for your personal data on
					Titan.
				</p>
				<p>
					Titan runs the website at titan.tf, the Titan Team Fortress 2 game
					servers and the Titan apps. This page describes what those store about
					you today. For questions or requests, write to{" "}
					<MailLink email={PRIVACY_EMAIL} />.
				</p>
				<p>
					Our Data Protection Officer can be reached at the same address,{" "}
					<MailLink email={PRIVACY_EMAIL} />.
				</p>
			</>
		),
		id: "who",
		title: "Who we are",
	},
	{
		body: (
			<>
				<LegalTable
					head={["What", "Where it comes from", "Why"]}
					rows={[
						[
							"SteamID, Steam name and avatar",
							"Steam, when you sign in or join one of our game servers. Name and avatar are refreshed at each sign-in.",
							"Your account and public profile",
						],
						[
							"Country",
							"Your Steam profile, at your first sign-in",
							"Shown on your profile",
						],
						[
							"Sign-in sessions: IP address, browser user agent, expiry",
							"Your browser or app when you sign in",
							"Keeping you signed in and secure",
						],
						[
							"Device list: browser, operating system, country, IP address, a device name you choose",
							"Your browser, and Cloudflare for the country, when you open Settings, Sessions",
							"Showing you where you are signed in so you can sign devices out",
						],
						[
							"IP address and country when you join a game server",
							"The game server, using a country database stored on the server",
							"The country is shown to players when you join. The IP address arrives with the join record. Staff can ban it together with the account of a player who broke the rules, and our anti-cheat does so for a cheater; then we keep it to refuse joins from it.",
						],
						[
							"Game history: when you join and leave which server and map, why you left, playtime, levels, stats and items",
							"Our game servers",
							"Running the servers, progression and moderation",
						],
						[
							"What our anti-cheat noticed: the kind of detection, how often, when and on which server, with your SteamID and nickname",
							"Our game servers",
							"For staff to look into. A detection alone bans nobody.",
						],
						[
							"Whether your SteamID is on a public list of known Team Fortress 2 cheaters. We look it up when staff open the page and don't store it",
							"Two public lists on GitHub: TF2 Bot Detector and Milenko's list",
							"A hint for staff. It never bans you or keeps you out by itself",
						],
						[
							"Chat lines, in game and on the website, with your SteamID, server and map; and what you write in our Discord chat channel, with your Discord name, and your username when you don't show there as your player",
							"Our game servers and the website",
							"Chat, and moderation",
						],
						[
							"What you post: posts, comments, forum threads, workshop entries, trade offers, tickets, reports and staff applications",
							"You",
							"Running those features",
						],
						[
							"Views of posts and profiles: the day, the country of the request, where the view came from, profile links clicked, and a code for the visitor that changes every day",
							"Your visits to titan.tf",
							"Insights: players see how many people viewed them, never who",
						],
						[
							"Optional settings: contact email (never shown to other players), username, trade URLs, birthday as day and month only, timezone, privacy settings",
							"You, in Settings",
							"The features they belong to",
						],
						[
							"Your age answers: whether you said you are 16 or older and 18 or older, and when. Not your date of birth",
							"You, on the website or in game",
							"Keeping Titan for people aged 16 or older, and games of chance, chests and card payments for people aged 18 or older",
						],
						[
							"Discord: account id, username, sign-in tokens Discord gives us, whether the Discord bot may show your stats or message you, whether chat shows you as your player (on until you turn it off), and whether your profile shows your username",
							"Discord, when you link your account",
							"Linked Discord features",
						],
						[
							"GitHub: account id, login, sign-in tokens GitHub gives us (public profile access only), whether your profile shows your login, and your commits to titan.tf's public GitHub repositories",
							"GitHub, when you link your account, and GitHub's public API",
							"Your profile and the Contributor badge",
						],
						[
							"Payments: Polar order and subscription ids, product, amount, status and refunds; for key payments, the Steam trade offer and item ids",
							"Polar and Steam",
							"Delivering what you bought, refunds and support, and ending a card subscription at the end of its paid period when the account is banned past that date",
						],
						[
							"Ledger: every change to your XP, credits and gems",
							"Titan",
							"Keeping balances correct",
						],
						[
							"Staff applications: nickname, Steam profile, other accounts, Discord tag, email, date of birth, country and your answers",
							"You, when you apply for staff",
							"Staff recruitment",
						],
						[
							"Notifications: the push token and device name of the mobile app; for a browser its push address, and for a browser and the launcher a keyed hash of the network they are on, never the IP address itself",
							"The Titan mobile app and your browser, when you allow notifications, and the launcher while it runs",
							"Sending you notifications, each of them once",
						],
						[
							"Emails we send you: the address, the kind of email, what it is about and when it was sent",
							"Titan, once you have added a contact email",
							"Sending each email once, and trying again when sending fails",
						],
						[
							"App logs: request method, path, request id, status and duration",
							"Our API and web servers",
							"Running and fixing the service",
						],
						[
							"Error reports: what went wrong, the page or screen, the version of the site or app, and your account when you are signed in. When TF2 crashes or hangs after you join a server from the launcher, also the map and the seconds since the join",
							"The website, the apps, the browser extension and the launcher, when something in them fails",
							"Finding and fixing faults",
						],
						[
							"Web access log: your IP address, the request line, status, referrer and browser string",
							"The web front of our server",
							"Running and protecting the website",
						],
					]}
				/>
				<p>
					If you used the old titan.tf site, the data it held was imported,
					including its login history (IP address, country, browser and
					operating system) and the last IP address it saw for you.
				</p>
				<p>
					We email you only at a contact email you have confirmed. The one email
					before that is the code that confirms it. Receipts, ban and appeal
					notices, sign-in links and codes you ask for, and the notice that your
					account was deleted are always sent to it. Emails about gifts, trades,
					market sales, support replies, recaps and birthdays are on until you
					turn them off in{" "}
					<Link href="/settings/general">Settings, General</Link> or with the
					link in the email. Digests and news are off until you turn them on.
				</p>
			</>
		),
		id: "collect",
		title: "What we store and why",
	},
	{
		body: (
			<>
				<LegalTable
					head={["Purpose", "Legal basis"]}
					rows={[
						[
							"Your account and sign-in, your profile, the game servers and your progression, chat and the other community features, and what you buy, including delivery and refunds",
							"Contract: we need this data to provide the service you use",
						],
						[
							"Enforcing the rules: bans, reports, appeals, preventing cheating and abuse, and keeping Titan secure (sign-in sessions, logs, rate limits)",
							"Legitimate interest: keeping Titan fair and safe for everyone on it",
						],
						[
							"Linking Discord or GitHub, letting the Discord bot show your stats or message you, mobile and browser push notifications, the optional contact email and the emails we send to it, and staff applications",
							"Consent: these happen only when you choose them",
						],
					]}
				/>
				<p>
					You can take back consent where a way exists today: unlink Discord or
					GitHub in{" "}
					<Link href="/settings/connections">Settings, Connections</Link>, turn
					off /sharing with the Discord bot or the chat switch in Connections,
					sign out of the mobile app to remove its push token, or turn off
					browser notifications or clear your contact email in Settings.
				</p>
			</>
		),
		id: "legal-basis",
		title: "Legal basis",
	},
	{
		body: (
			<>
				<p>
					Your profile is public unless you turn on Private profile in{" "}
					<Link href="/settings/privacy">Settings, Privacy</Link>. A public
					profile shows your country, where you are playing, when you were last
					seen, your stats and your play history (each session's server, map,
					length and why it ended). A private profile is visible only to you and
					to moderators. Private inventory works the same way for your
					inventory.
				</p>
				<p>
					A public list of the last 50 disconnects from our servers shows player
					names, server, map and reason, whatever your privacy settings are.
				</p>
				<p>
					When you join a game server, players there see a message with your
					name, level and country, unless they have turned these messages off.
					Pointing at a spray on a game server shows the name and SteamID of the
					player who sprayed it.
				</p>
				<p>
					Staff can see your in-game chat history. Staff with the right role can
					see the IP address and browser of your sign-in sessions.
				</p>
			</>
		),
		id: "visibility",
		title: "Who can see it",
	},
	{
		body: (
			<>
				<LegalTable
					head={["Service", "What it receives", "Why"]}
					rows={[
						[
							"Cloudflare",
							"All traffic to the website, including your IP address. Cloudflare R2 also stores our encrypted database backups.",
							"Network protection and delivery, backup storage",
						],
						[
							"Microsoft Azure (website, database and log storage in Hong Kong; game servers in Malaysia and Germany)",
							"Everything stored on our main server, and in Hong Kong a second encrypted copy of our database backups",
							"Hosting the website, database and game servers, backup storage",
						],
						[
							"Microsoft Azure (spare game files in North Europe, Ireland)",
							"Your IP address and the requests for map and content files, when your game is in Russia or tries a download a second time",
							"Game file downloads when the first place fails",
						],
						[
							"Microsoft Azure (Frankfurt, Hong Kong, Kuala Lumpur and Virginia)",
							"Your IP address and browser string, when your browser loads a small file from the places with a server to measure your ping",
							"Ping numbers in the server list",
						],
						[
							"Hetzner (Germany)",
							"Older copies of the database, on our previous server",
							"The website ran there until December 2026",
						],
						[
							"Valve (Steam)",
							"Your SteamID, in calls to Steam's API and in trade offers",
							"Sign-in, profile data and item trades",
						],
						[
							"Polar",
							"Your Titan user id and what you buy. Polar collects your payment and billing details itself.",
							"Card payments, subscriptions and refunds",
						],
						[
							"PayPal",
							"Your payment, if you pay a sponsored server order by PayPal",
							"Payment",
						],
						[
							"Discord",
							"When you link Discord: the sign-in. In staff channels: report, ticket and application titles with nicknames and short excerpts, in-game ban notices with SteamIDs and reasons, and names in some forum, activity, casino and server notices.",
							"Linked account, staff alerts",
						],
						[
							"GitHub",
							"When you link GitHub: the sign-in. To check the Contributor badge we read the public contributor lists of titan.tf's public repositories; nothing about you is sent.",
							"Linked account, Contributor badge",
						],
						[
							"Other sites you sign in to with Titan",
							"Your Steam ID and Titan account number, and your name and avatar when the site asks for them. Only after you press Allow on a page that lists it. Never your email.",
							"Signing in to those sites",
						],
						[
							"Expo; for browser notifications, the push service of your browser's maker, such as Google, Mozilla, Apple or Microsoft",
							"Expo: your push token and the notification text. The browser's push service: the push address of your browser and the notification encrypted, so it cannot read it.",
							"Mobile app and browser notifications",
						],
						[
							"Plausible Analytics (Community Edition) at data.amajor.ai, run by A Major on Amazon Web Services in Singapore, behind Cloudflare",
							"From the production website, the script sends the address of each page you view, the page you came from, and the address of links you click that leave the site; like any web request, this reaches the server with your IP address and browser string. If you are signed out and no other site sent you, it starts only when you move the mouse, touch the page or press a key. Per page view it stores the time, site, a hashed visitor id, a session id, the page path, the referrer, your country and region, screen size, operating system, browser and campaign tags. It stores no IP address.",
							"Counting visits",
						],
						[
							"useSend at send.amajor.ai, run by A Major on Microsoft Azure in Hong Kong, behind Cloudflare",
							"Your contact email address, the email itself and whether it was delivered. It does not track whether you open an email or click a link in it.",
							"Sending email",
						],
						[
							"Amazon SES (Virginia, United States)",
							"Your contact email address and the email, passed on by useSend",
							"Delivering email",
						],
						[
							"Cloudflare R2 (Asia-Pacific region), at zeus.titan.tf",
							"Requests for the map and content files your game downloads",
							"Game file downloads",
						],
						[
							"KLIPY",
							"When you open the GIF picker or view a post with a GIF, your browser asks KLIPY directly, which receives your IP address and browser string. The picker also sends the words you search for, a random code kept in your browser (not your name, SteamID or account) and which GIF you posted.",
							"Finding and showing GIFs",
						],
						[
							"YouTube, Twitch, Vimeo, Dailymotion and image hosts",
							"When you view a page with a video or image that a user or staff member embedded, it loads from that provider's own site, which receives your IP address and browser string.",
							"Showing embedded videos and images",
						],
						[
							"ayeT-Studios, its consent banner and its advertisers",
							"Only when you press Watch an ad in the Bank: your IP address, your browser string, your Titan account number, a number for that ad and your answer to the consent banner. They tell us when you finished the ad.",
							"Ads you choose to watch for gems",
						],
					]}
				/>
			</>
		),
		id: "services",
		title: "Other services that receive data",
	},
	{
		body: (
			<p>
				Our main server, with the database, is in Hong Kong. The game servers
				are in Malaysia and Germany. Analytics data is in Singapore. The game
				files players download are in Cloudflare R2's Asia-Pacific region, with
				a spare copy at Microsoft Azure in North Europe. The small files that
				measure your ping are in Frankfurt, Hong Kong, Kuala Lumpur and
				Virginia. Emails we send are stored in Hong Kong and delivered through
				the United States. Encrypted database backups are in Cloudflare R2's
				Asia-Pacific region, outside the EU, with a second copy at Microsoft
				Azure in Hong Kong. Older copies of the database, made for backups and
				for a planned server move, are at Microsoft Azure in Hong Kong,
				Singapore and Malaysia, and on our previous server at Hetzner in
				Germany. The other services in the table above handle data in their own
				locations.
			</p>
		),
		id: "transfers",
		title: "Where your data is",
	},
	{
		body: (
			<>
				<LegalTable head={["Data", "How long"]} rows={RETENTION_ROWS} />
			</>
		),
		id: "retention",
		title: "How long we keep it",
	},
	{
		body: (
			<>
				<p>These are the cookies Titan sets:</p>
				<LegalTable
					head={["Cookie", "Purpose", "Lifetime"]}
					rows={COOKIE_ROWS}
				/>
				<p>
					The site also keeps settings in your browser's local storage, for
					example your light or dark theme, chat read state, dismissed banners,
					sound and game preferences, and the code of an invite link for 7 days.
					This stays in your browser.
				</p>
				<p>
					The Plausible analytics script sets no cookies and writes nothing to
					your browser's storage. It only reads one local storage flag,
					plausible_ignore, which turns it off when set to true. We set no
					advertising cookies. When you press Watch an ad in the Bank, a banner
					asks for your choices first, and the ad companies may then set their
					own cookies.
				</p>
				<p>
					A video embedded in a post loads from the provider's own site
					(YouTube's no-cookie address, Twitch, Vimeo or Dailymotion), which may
					set its own cookies under its own policy.
				</p>
			</>
		),
		id: "cookies",
		title: "Cookies",
	},
	EXTENSION_SECTION,
	{
		body: (
			<>
				<p>What you can do yourself today:</p>
				<ul>
					<li>
						Make your profile or inventory private in{" "}
						<Link href="/settings/privacy">Settings, Privacy</Link>.
					</li>
					<li>
						See your signed-in devices and sign them out in{" "}
						<Link href="/settings/sessions">Settings, Sessions</Link>.
					</li>
					<li>
						Unlink Discord or GitHub, or hide them from your profile, in{" "}
						<Link href="/settings/connections">Settings, Connections</Link>.
					</li>
					<li>
						Stop sharing with a site you signed in to with Titan, in{" "}
						<Link href="/settings/connections">Settings, Connections</Link>.
					</li>
					<li>Change or clear your contact email and other settings.</li>
					<li>
						Download a copy of your data, or delete your account, in{" "}
						<Link href="/settings/data">Settings, Your data</Link>. A deletion
						runs 14 days after you confirm it, and you can cancel it until then.
					</li>
				</ul>
				<p>
					Your Steam account cannot be unlinked. For a correction, or for a copy
					or deletion you cannot ask for yourself, write to{" "}
					<MailLink email={PRIVACY_EMAIL} />.
				</p>
				<p>
					Depending on where you live, data protection law may give you rights
					over your data, and you can complain to your data protection
					authority.
				</p>
			</>
		),
		id: "rights",
		title: "Your choices and rights",
	},
	{
		body: (
			<p>
				When what we store changes, we update this page and the date at the top.
			</p>
		),
		id: "changes",
		title: "Changes to this policy",
	},
];

export default function PrivacyPage() {
	return (
		<LegalDocument
			current="/privacy"
			intro={
				<p>
					What Titan stores about you, why, for how long, which other services
					receive it, the cookies we set and what you can do about it.
				</p>
			}
			sections={SECTIONS}
			title="Privacy Policy"
			updated="2027-01-02"
		/>
	);
}
