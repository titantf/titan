import type { Metadata } from "next";
import Link from "next/link";

import {
	type LegalDocSection,
	LegalDocument,
	LegalTable,
} from "@/components/core/legal-document";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import {
	MaWeaponBansTable,
	MaWeaponBansVotes,
} from "@/components/servers/ma-weapon-bans";
import { MA_WEAPON_BANS_REPO } from "@/lib/ma-weapon-bans";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"The rules of conduct on Titan's website, TF2 servers, Discord and Steam group: chat, names, trading, reporting, how rules are enforced and how to appeal a ban.",
	path: "/rules",
	title: "Rules",
});

const SECTIONS: LegalDocSection[] = [
	{
		body: (
			<>
				<p>
					These rules apply on the Titan website and forum, on our game servers,
					and in our Discord servers and Steam group.
				</p>
				<p>
					Not knowing a rule does not excuse breaking it. Having Titan+ does not
					exempt you either.
				</p>
			</>
		),
		id: "scope",
		title: "Where the rules apply",
	},
	{
		body: (
			<ul>
				<li>
					Respect other people. No discrimination, hate speech, threats,
					harassment, spam or flooding, and nothing illegal.
				</li>
				<li>Light swearing is fine; being a nuisance is not.</li>
				<li>
					No sexual or disturbing content, including in names, avatars, posts
					and anything else you upload.
				</li>
				<li>Never share private information, yours or anyone else's.</li>
				<li>Do not advertise other communities or platforms.</li>
				<li>
					Do not make up rules that do not exist or enforce them on others.
				</li>
				<li>
					Follow what staff tell you. If a staff member abuses their position,
					report them with evidence.
				</li>
				<li>
					Do not use another account to get around a ban. A ban lasts for its
					full length.
				</li>
			</ul>
		),
		id: "everywhere",
		title: "Everywhere",
	},
	{
		body: (
			<>
				<p>Chat on Titan has limits that the software applies by itself:</p>
				<ul>
					<li>
						In game, if you keep sending the same line within 10 seconds of the
						last one, the fourth and fifth repeats are blocked with a warning
						and the sixth gags you for 20 seconds. A chat line can be up to 255
						characters.
					</li>
					<li>
						On the website, a chat message can be up to 500 characters, and you
						can send up to 8 messages in 10 seconds.
					</li>
					<li>Moderators can delete chat messages on the website.</li>
					<li>
						On game servers, players can vote to mute someone, and staff can
						mute or gag players.
					</li>
				</ul>
			</>
		),
		id: "chat",
		title: "Chat",
	},
	{
		body: (
			<ul>
				<li>
					A username can have up to 32 letters and numbers, and no two players
					can have the same one.
				</li>
				<li>
					Guild names cannot pretend to be staff or Titan. The site refuses
					names that contain Titan, Official, Staff, Moderator, Admin or Hype.
				</li>
				<li>
					Custom item names and descriptions cannot pretend to be from staff or
					contain links; the site refuses them.
				</li>
				<li>
					Names, avatars and profile text follow the rules for content above.
				</li>
			</ul>
		),
		id: "names",
		title: "Names and profiles",
	},
	{
		body: (
			<>
				<ul>
					<li>
						Play fair. No cheating, griefing, exploiting bugs or glitches, and
						no pretending to be someone else. Saying in public that you cheat
						counts as cheating, even if you do not.
					</li>
					<li>
						Griefing includes stalling the game on purpose, keeping opponents
						out of the play area, camping their spawn too much, and trying to
						lag or crash a server.
					</li>
					<li>Report bugs and glitches as soon as you find them.</li>
					<li>
						Use a microphone that does not disrupt others. Playing music is
						allowed; loud, distorted audio is not.
					</li>
					<li>
						Use the call-admin command only when you really need staff. It
						alerts staff.
					</li>
					<li>
						Do not abuse votes. A vote kick (20 minutes) needs 60% of players, a
						vote ban (20 minutes) 80% and a vote mute 60%, and voting needs at
						least 5 players on the server. Leaving and rejoining does not clear
						the votes against you.
					</li>
					<li>
						No sprays showing pornography, hate speech, real gore, death or
						abuse. Staff can remove sprays and ban players from spraying.
					</li>
				</ul>
				<p>Some game modes add their own rules:</p>
				<LegalTable
					head={["Game mode", "Extra rules"]}
					rows={[
						[
							"Deathrun",
							"As the boss, do not kill yourself to skip the round; type !freerun for a free run or clear your queue points before your turn. Do not stall the round, use Engineer buildings to win a minigame, or fake a free run.",
						],
						[
							"Freak Fortress",
							"As the boss, do not kill yourself or farm rage (taking map damage on purpose or pretending to be away). Do not stall or camp out of reach; an Engineer may stay put only with an active sentry. Do not block the boss with teleporters.",
						],
						[
							"Slender Fortress",
							"Do not keep killing yourself on the red team.",
						],
						[
							"Dodgeball",
							"No side shooting, redirecting rockets to other players, stealing rockets aimed at someone else, crossing into the other side, or shooting rockets down out of the map.",
						],
						[
							"Mann vs Machine",
							"Do not stall the game by keeping robots out of the play area.",
						],
						[
							"Machine Attacks",
							<>
								Do not try to kill teammates on elevators or keep robots out of
								the play area. Some weapons are{" "}
								<Link href="#machine-attacks-weapons">banned</Link>.
							</>,
						],
					]}
				/>
			</>
		),
		id: "game-servers",
		title: "Game servers",
	},
	{
		body: (
			<>
				<p>
					Some weapons crash the server or other players when their Machine
					Attacks upgrades are stacked, so they are banned on Machine Attacks
					maps. Spawn with one and the server gives you the class&apos;s stock
					weapon instead. In game, type <code>!weaponbans</code> or open{" "}
					<code>!help</code>, This server, Weapons turned off here.
				</p>
				<MaWeaponBansTable />
				<p>
					To have a ban added or lifted, suggest it in the <MaWeaponBansVotes />
					. When players vote for it and staff accept it, it is in the game from
					the next map change on. The plugin that enforces the list is public in{" "}
					<a href={MA_WEAPON_BANS_REPO} rel="noopener">
						titantf/Machine-Attacks
					</a>
					.
				</p>
			</>
		),
		id: "machine-attacks-weapons",
		title: "Machine Attacks banned weapons",
	},
	{
		body: (
			<ul>
				<li>Do not flood the website with posts or the forum with threads.</li>
				<li>
					Do not offer to trade items, credits or gems for real money, gift
					cards or crypto. The site refuses trade texts that do.
				</li>
			</ul>
		),
		id: "website",
		title: "Website, forum and trading",
	},
	{
		body: (
			<ul>
				<li>
					Follow Discord's Community Guidelines and Terms of Service, and
					Steam's rules and Subscriber Agreement.
				</li>
				<li>
					Keep each channel to its topic and read its pinned messages. Use bot
					commands in the bot channels.
				</li>
				<li>Do not mention people or groups without a reason.</li>
				<li>
					Warn people before posting a loud video. No cursed content and no
					spamming the same memes.
				</li>
				<li>Channels marked NSFW are only for people aged 18 or older.</li>
				<li>
					Discord and Steam can also act on their own rules, separately from
					anything we do.
				</li>
			</ul>
		),
		id: "discord-steam",
		title: "Discord and Steam group",
	},
	{
		body: (
			<>
				<p>
					Report a player at <Link href="/support/report">Support, Report</Link>{" "}
					with their name and Steam identity, your evidence, a description of
					what happened and any files that show it. You need to be signed in.
					Staff read each report and answer you there. On a game server, !report
					sends a bug report.
				</p>
			</>
		),
		id: "reporting",
		title: "Reporting",
	},
	{
		body: (
			<>
				<p>
					Staff enforce these rules with strikes, bans, mutes and gags. When you
					break a rule, staff can give you a strike. You are told at once, with
					the reason and how many you have.
				</p>
				<ul>
					<li>
						The first and second strike are warnings. Staff can add a timed ban
						or a mute to them.
					</li>
					<li>
						The third strike is a permanent ban from the website and every Titan
						server.
					</li>
					<li>
						Strikes do not expire; they count until staff take them back. One
						incident gives you one strike at most.
					</li>
					<li>
						Cheating, raiding our Discord server and spam floods are a permanent
						ban at once, without strikes.
					</li>
				</ul>
				<p>
					When you are signed in, your strikes are listed at the top of the{" "}
					<Link href="/bans">Ban Board</Link>. Only you and the staff can see
					them. If a strike is wrong, open a{" "}
					<Link href="/support">support ticket</Link>. If you are banned because
					of it, appeal the ban.
				</p>
				<p>
					How bans work is set out in the{" "}
					<Link href="/terms#bans">Terms of Service</Link>: website bans can be
					for a number of days or permanent, and bans issued in game last up to
					7 days, except for the permanent ban at the third strike.
				</p>
				<p>
					Only bans you believe are mistaken can be appealed. When a sign-in is
					refused because of a ban, the site shows the reason, the end date and
					an appeal form; staff answer the appeal on that page. A banned player
					who joins a game server is pointed to titan.tf/support.
				</p>
			</>
		),
		id: "enforcement",
		title: "Enforcement and appeals",
	},
	{
		body: (
			<p>When the rules change, we update this page and the date at the top.</p>
		),
		id: "changes",
		title: "Changes to the rules",
	},
];

export default function RulesPage() {
	return (
		<>
			<JsonLd data={breadcrumbList([{ name: "Rules", path: "/rules" }])} />
			<LegalDocument
				current="/rules"
				intro={
					<p>
						How to behave on Titan, what the software enforces by itself, and
						what happens when a rule is broken.
					</p>
				}
				sections={SECTIONS}
				title="Rules"
				updated="2027-01-01"
			/>
		</>
	);
}
