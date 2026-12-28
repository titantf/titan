// The articles of the old Help Center (titantf/titan#841) and the docs page
// each one is on now. Two things read this list: the redirects of the old
// addresses (legacy-redirects-help.ts) and the docs search, which still finds
// a page by the question its article asked (docs/help-questions.ts). When a
// docs page or heading moves, change its address here.
// No imports: next.config.ts loads it.

export interface HelpArticle {
	/** The docs page, with the heading the article is under. */
	href: string;
	/** Its number in the old address: /help/article/<number>. */
	number: number;
	/** The question it answered: its old title. */
	question: string;
}

/** number | docs page below /docs | question */
const ARTICLES = `
1 | getting-started#what-is-titantf | What is Titan.TF?
2 | servers/versions#what-the-numbers-mean | What do the numbers in a Titan version mean?
3 | servers/versions#check-a-servers-version | How do I check which Titan version a server runs?
4 | servers/versions#when-a-server-updates | Why is this server running an older Titan version?
5 | servers/versions#updates | Where can I find the patch notes?
6 | rules/staff#the-team | What is Team Titan?
7 | economy#gems | What are gems?
8 | economy/gems#exchange-rates | How do I convert Titan credits into gems?
9 | economy/gems#when-an-order-failed | Why was my Bank order marked as failed?
10 | economy/gems#delivered-but-nothing-arrived | My Bank order is marked as delivered but I got nothing. What now?
11 | help/troubleshooting#i-cant-hear-custom-item-sounds | Why can't I hear DLC sounds?
12 | help/downloads#titan-content | Where can I download the optional DLC?
13 | help/bans#appealing-a-ban | How and where can I appeal a ban?
14 | community/activity-feed#edit-or-delete-a-post | How do I restore an accidentally deleted post?
15 | rules/staff#the-team | Who is responsible for the moderation team?
16 | rules | Are there rules to follow?
17 | community/events | What are the types of events?
18 | help/troubleshooting#windows-taskbar-shows-over-the-game | Why is the Windows taskbar showing over my game?
19 | economy/titan-plus | What is Titan+?
20 | economy/titan-plus#refunds | Can I refund Titan+?
21 | help/troubleshooting#pressing-0-does-not-close-the-menu | Why does pressing 0 not close the menu?
22 | commands | Where can I find all the commands?
23 | progression | What is the progression system?
24 | economy/titan-plus#your-tag-in-game | How do I set a custom tag and tag colour with Titan+?
25 | help/troubleshooting#buffer-overflow-in-mvm | Why do I get disconnected with Buffer overflow in net message in MvM?
26 | help/troubleshooting#find-your-tf-folder | How do I find my tf folder?
27 | help/troubleshooting#missing-map | Why can't I join because of a missing map?
28 | help/troubleshooting#missing-models-textures-or-sounds | Why are models, textures or sounds missing?
29 | chat#name-and-chat-colours | Custom Chat Colors
30 | servers/game-modes#machine-attacks | What is Machine Attacks?
31 | getting-started/levels#level-formula | Levels and XP table
32 | servers/ff2-x10 | Freak Fortress 2 x10 weapon stats
36 | help/troubleshooting#high-ping | Why is my ping high on Titan servers?
37 | help/troubleshooting#change-your-body-colour-back | How do I change my body colour back to normal?
101 | getting-started#after-your-first-sign-in | What should I do after signing in for the first time?
102 | getting-started/in-game-settings | How do I change my in-game settings?
103 | getting-started/account#signing-in | How do I sign in?
104 | getting-started/account#changing-steam-accounts | Can I unlink Steam or move my account to another Steam account?
105 | getting-started/account#username-status-and-biography | How do I change my username, status, biography or birthday?
106 | getting-started/account#privacy | How do I make my profile or inventory private?
107 | community/profiles | What is on my profile page and how do I change it?
108 | getting-started/account#devices-and-sessions | How do I see where I'm signed in and sign out other devices?
109 | getting-started/account#terms-privacy-policy-and-your-data | Where are the Terms of Service and Privacy Policy, and how do I ask about my data?
110 | servers/game-modes | What game modes can I play on Titan?
111 | servers/in-game-events | What holiday events happen on Titan servers?
112 | servers#hopping-servers-in-game | How do I find and join a Titan server?
113 | servers/maps | How do I use the Map Database?
114 | servers/versions#updates | How do I follow new updates?
115 | servers/maps#request-a-map | How do I ask for a map to be added, updated or removed?
116 | servers/sponsored#billing | How do invoices, renewals and cancelling work for sponsored servers?
117 | servers/sponsored | How do I sponsor my own Titan server?
118 | servers/supplies | What are supply drops, supply chests and supply faucets?
119 | help/reporting#writing-a-good-bug-report | How do I report a bug on a server or the website?
120 | help/troubleshooting#slow-downloads-when-joining | Why are map and file downloads slow when I join?
121 | progression/challenges | How do Campaign contracts work?
122 | progression/contracts | How do contracts work?
123 | getting-started/levels#base-xp | How do I earn XP?
124 | progression/leaderboards | How do the leaderboards work?
125 | progression/quests | How do Daily contracts work?
126 | progression/seasons | How do seasons work?
127 | progression/battle-pass | How does the battle pass work?
128 | progression/dailies | What are dailies and how do I collect them?
129 | progression/missions | What are Team Contracts?
130 | community/titles | What are titles and how do I win one?
131 | getting-started/levels#level-up-rewards | What do I get when I level up?
132 | economy | What is the difference between credits, gems and lucky coins?
133 | economy/gems#exp-packs | What are EXP packs and how do I use them?
134 | economy/referrals | How do referrals work and how many gems do I get?
135 | economy/gems#ledger | Where can I see every change to my credits and gems?
137 | economy/shop#buying | How do the cart and the Orders page work?
138 | economy/flair | What is profile flair and how do I get it?
139 | economy/gifts | How do I send a gift to another player?
140 | economy/buying | How do I buy credits, gems or Titan+ and which payment methods are accepted?
141 | economy/gifts#promotion-codes | How do I redeem a promo code or gift card code?
142 | economy/buying#if-a-purchase-did-not-arrive | What should I do if my purchase did not arrive?
143 | economy/shop | How does the item shop work?
144 | economy/supply-store | How does the Supply Store work?
145 | economy/text-items | How do name tags, name paints and chat bubbles work?
146 | economy/titan-plus#manage-or-cancel-a-card-subscription | How do I manage or cancel my Titan+ subscription?
147 | economy/titan-plus#subscriber-settings | How do I change my Titan+ settings?
148 | economy/market | How do I buy and sell items on the Market?
149 | economy/market#buy-orders | How do buy orders work?
150 | economy/chemistry-sets | What are Chemistry Sets?
151 | economy/chests | How do I get and open chests? Do I need a key?
152 | economy/collection | What is the collection book?
153 | economy/inventory | How does my inventory work?
154 | economy/loadout | How do I equip items in my loadout?
155 | economy/market#bundles | What are bundles?
156 | economy/trading#trading-safely | How do I trade safely and avoid scams?
157 | economy/inventory#selling-and-deleting | How do I sell items to the shop, delete them or protect them?
158 | economy/trading#common-scams | Can I withdraw items to Steam?
159 | economy/trading | How do I trade with another player?
160 | economy/trade-posts | How do trade posts work?
161 | economy/chests#trading-cards | How do trading cards work?
162 | casino/break-the-safe | How does Break the Safe work?
163 | casino/coinflips | How do coinflips work?
164 | casino/giveaways | How do giveaways work?
165 | casino#no-house-cut-between-players | Does the arcade take a fee or house cut?
166 | casino/in-game | How does the in-game casino work?
167 | economy/inventory#items-in-games | Where are my items while they are in a game?
168 | casino/jackpot | How does the Super Jackpot work?
169 | community/leaderboards | How does the arcade leaderboard work?
170 | casino/lottery | How does the lottery work?
171 | economy#lucky-coins | What are lucky coins and how do I get them?
172 | casino | What is the Titan arcade?
173 | casino#stay-in-control | How do I play the arcade responsibly?
174 | casino/provably-fair | What does provably fair mean?
175 | casino/the-climb | How do I play The Climb?
176 | casino/titan-farm | How does Titan Farm work?
177 | casino/titan-farm#seeds | How do I get seeds and water friends' crops on Titan Farm?
178 | casino/provably-fair#verify-a-round | How do I verify an arcade round?
179 | community/events#hosting-an-event | How do I host or join an event?
180 | community/advent-calendar | How does the Advent Calendar work?
181 | community/history#return-of-the-legends | What is Return of the Legends?
182 | community/events#daily-raids | What is the daily raid?
183 | community/birthdays | How do I set my birthday?
184 | community/couples | What is the couples leaderboard?
185 | community#discord-and-steam-group | Is there a Titan Discord server or Steam group?
186 | community/studio | What is Studio?
187 | community/emotes | How do emotes work?
188 | community/forum | How do I use the forum?
189 | community/item-designer | What is the Item Designer?
190 | community/lfg | How do I find a group to play with?
191 | community/profiles#find-and-follow-players | How do profiles and following work?
192 | community/votes | How do community votes work?
193 | community/chat | How does the website chat work?
194 | community/workshop#collections | How do Workshop collections work?
195 | community/workshop#submitting | How do I submit something to the Workshop?
196 | community/workshop#voting | How do Workshop voting and favourites work?
197 | community/activity-feed | How does the feed work?
198 | servers/versions#updates | Where can I read Titan news and patch notes?
199 | community/activity-feed#edit-or-delete-a-post | How do I edit or delete my post?
200 | formatting | How do I format text in posts, comments and my bio?
201 | help/website#theme-and-layout | How do I change the site's theme, colours and layout?
202 | help/website#notifications | Where do I find my notifications?
203 | help/website#search | How do I search the site?
204 | help/reporting#writing-a-good-bug-report | How do I report a bug or exploit?
205 | help/reporting | How do I report a player?
206 | help/reporting#reporting-a-post-comment-or-thread | How do I report a post, comment or forum thread?
207 | help/tickets | How do support tickets work?
208 | help/reporting#documenting-evidence | What evidence should I include in a report?
209 | help/reporting#what-happens-after-you-report | What happens after I report someone?
210 | help/bans#mutes-and-gags | Can I be muted or gagged?
211 | help/bans | Is a game ban different from a website ban?
212 | help/bans#what-a-ban-does | What happens when I am banned?
213 | help/applications | How do I apply to join the staff team?
214 | help/creator-sponsorship | How does creator sponsorship work?
215 | help#support | How do I contact the staff?
216 | rules/staff#the-team | What can moderators and admins do?
217 | api | Does Titan have a public API?
218 | help/website#statistics | What can I see on the Statistics page?
219 | help/website#world-map | What does the World Map show?
220 | help/bans#strikes | What are strikes?
221 | economy/inventory#say-sounds | How do say sounds work?
222 | economy/inventory#taunts | How do Taunt items work?
223 | community/secret-santa | How does Secret Santa work?
224 | community/guilds | How do guilds work?
225 | economy/inventory#repairing-a-weapon | How do I repair a worn weapon?
226 | economy/inventory#blueprints | What are blueprints and how do I craft?
227 | economy/chests#unusual-items | What are Unusual items?
228 | help/launcher | What is the Titan Launcher?
229 | community/private-messages | How do private messages work?
`;

export const HELP_ARTICLES: HelpArticle[] = ARTICLES.trim()
	.split("\n")
	.map((line) => {
		const [number = "", page = "", question = ""] = line.split(" | ");
		return { href: `/docs/${page}`, number: Number(number), question };
	});
