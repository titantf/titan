// Which song has which cover, and where the cover is from (#1736). One line per
// song: song|cover|release|MusicBrainz release group. The song is the item name
// without "REM: " and the like, the cover its file in ./music-covers.ts.
//
// No cover: no sure match, the item keeps the drawn record. No release group: a
// picture of our own. The covers are small copies from the Cover Art Archive,
// and the rights stay with their owners: to take one down, empty its line here
// and give its items another picture in the item editor.
//
// The Round Music tracks (#305) are on Fight Songs, TF2's own album; the
// Kazotsky Kick is its "Soldier of Dance". The other Round Start Music is on no
// release, so each has a picture of our own.
export interface MusicCover {
	/** File name of the picture without its ending, null for the drawn record. */
	cover: string | null;
	/** Page of the release the cover is from. */
	link: string | null;
	/** Artist and title of that release. */
	release: string;
	song: string;
	status: "matched" | "own" | "none";
}

const LIST = `
2Pac Feat. James Brown - Unchained|2pac-feat-james-brown-unchained|James Brown & 2Pac – Django Unchained: Original Motion Picture Soundtrack|a42ff415-3f04-4ae9-a953-1a7983d87654
3rd Prototype & Lex Dave - Time (feat. Yohamna Solange)|3rd-prototype-lex-dave-time|3rd Prototype & Lex Dave feat. Yohamna Solange – Time|4d40028b-15b9-462d-ac6e-33afbfbcbf03
3rd Prototype - I Know|3rd-prototype-i-know|3rd Prototype – I Know|0cfdad24-af78-4d56-b93c-e35cc19f8ddb
A Day To Remember - Another Song About The Weekend|a-day-to-remember-another-song-about-the-weekend|A Day To Remember – Homesick|d5eee7a8-a87f-304e-a6bd-1dd756dd686f
a-ha - Take On Me|a-ha-take-on-me|a-ha – Take On Me|d8aadff5-81d2-3490-b865-ca77e64ad0c1
Acejax feat. Danilyon - By My Side|||
Akira Kushida - Ultimate Battle|||
Alan Silvestri - What We Need Is a Hero|alan-silvestri-what-we-need-is-a-hero|Alan Silvestri – Beowulf|f411f6b3-2fbd-39d0-9619-a090916430fa
Alan Walker - Fade|alan-walker-fade|Alan Walker – Fade|7af31d36-bae4-45af-ab7a-2d645cf0b3e9
Alesso - Heroes|alesso-heroes|Alesso feat. Tove Lo – Heroes (We Could Be)|0ba0433c-7bda-4e27-b314-7410618e7801
Alesso - REMEDY (Miles Away & AYMEN Remix)|||
Araki - Teo|||
Attack on Titan - Barricades|||
Au5 Last Heroes - Lush (feat. Holly Drummond)|au5-last-heroes-lush|Au5 & Last Heroes feat. Holly Drummond – Lush|22f1b0d7-e939-4f61-94eb-76b36596d927
Avicii - The Nights|avicii-the-nights|Avicii – The Days / Nights EP|5385dbd6-4731-46a7-97f0-89433b397018
Axwell Λ Ingrosso - Dreamer (Matisse Sadko Remix)|axwell-a-ingrosso-dreamer|Axwell Λ Ingrosso – Dreamer|3ca252e0-17b1-4bad-9758-d32a06349f50
BBC Sherlock Holmes - Titles|sherlock-soundtrack|David Arnold and Michael Price – Sherlock: Original Television Soundtrack Music From Series One|df2e0226-4776-47a8-afa0-8dca44ef0574
Beethoven Virus - Diana Boncheva|beethoven-virus-diana-boncheva|Diana Boncheva – Beethoven Virus|293c097d-d6ee-4ba6-b837-b595d7068184
Belgerem - Bonk Star|||
Belgerem - Bonkertainer|||
BLACKPINK - As If It's Your Last (Orchestral Cover)|||
BLACKPINK - Ddu-Du Ddu-Du (Orchestral Cover)|||
Bloom - Space Cruise|||
Bonus Round|round-start-bonus-round|Titan|
Bossfight - Nock Em|bossfight-nock-em|Bossfight – Nock Em|3d08252e-94f4-4f7e-8475-df10ffee61ce
Boys Like Girls - The Great Escape|boys-like-girls-the-great-escape|Boys Like Girls – The Great Escape|4a58da17-7061-3c42-9dc1-041d261af4d7
Brand X Music - Acid Reflux|||
BTS - FAKE LOVE (Orchestral Cover)|||
Built By Titan - Into the Mist (feat. Future Rivals)|||
BÔN - Anata wa|||
Calvin Harris - Summer|calvin-harris-summer|Calvin Harris – Summer|79dbda1d-97d3-4196-85e7-09f7bb11ca18
Carousel of Curses|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Celeste - Resurrection|celeste-resurrection|Lena Raine – Celeste Original Sound Collection|5bcd500e-8671-4f81-af0a-b9669a84ccb6
Conga|round-start-conga|Titan|
Cycle Hit|||
Dapper Dog - Frontier Justice|dapper-dog-frontier-justice|Dapper Dog – Frontier Justice|ba6fb859-fceb-4dac-a2d3-d2ab7275298b
Dark Skies|||
Darude - Moments CSGO|darude-moments-csgo|Darude feat. Sebastian Reyman – Moments|b3611077-fbce-4c97-abbf-cb8e30ff0f4b
David Guetta ft. Justin Bieber - 2U|david-guetta-ft-justin-bieber-2u|David Guetta feat. Justin Bieber – 2U|4f2b1c26-6eb9-4ad7-8c8a-df965deed1aa
daybreak CUBE - HOT FRESH|daybreak-cube-hot-fresh|Daybreak – CUBE|470cfb2c-7001-4cc6-aa08-64bf50c1ba58
Deck the Halls (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
Diamond Eyes - Everything|diamond-eyes-everything|Diamond Eyes – Everything|f06d1352-c7b8-42e6-ae5b-ea313cace1af
DJ HANMIN (디제이 한민) - Show Me Your BBA SAE|||
Dmitri Golovko - Amsterdam Chase (The Hitmans Bodyguard OST)|dmitri-golovko-amsterdam-chase|Dmitri Golovko – The Hitman’s Bodyguard: Original Motion Picture Soundtrack|21406767-86ac-4104-804a-afd500068bde
Dr - I Keep Holding On (My Hope Will Never Die)|||
Dragon Ball Z - Super Buu Theme (Original Speed)|dragon-ball-z-super-buu-theme|Bruce Faulconer – Buu: The Majin Sagas, DragonBall Z American Soundtrack|9d854762-4ae1-39e3-a222-0158a015926d
Dragon Ball Z - Super Buu Theme Theme (Sped Up)|||
DragonForce - Symphony Of The Night|dragonforce-symphony-of-the-night|DragonForce – Maximum Overload|531516fa-6318-44d5-9ad1-92eefbe3a1bb
Dreamcatcher - Lucky Strike|||
Drunken Pipe Bomb|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Echosmith - Cool Kids|echosmith-cool-kids|Echosmith – Talking Dreams|35a6be0d-59d5-45f9-b673-4adb6864e660
Electro-Light - Symbolism|electro-light-symbolism|Electro-Light – Symbolism|550f6f4c-15dc-4309-b4c9-541d9212c678
Engineer - Texas Style|||
Erectin' a River|||
Europe - The Final Countdown|europe-the-final-countdown|Europe – The Final Countdown|9954c556-3dda-47b2-90fb-ba7f1abb07cc
Even Floor|||
Fast Five Soundtrack - Brian Tyler - Convergence|fast-five-soundtrack-brian-tyler-convergence|Brian Tyler – Fast Five: Original Motion Picture Score|23819d7f-c84b-4016-9141-5c8f2c2da745
Faster Than a Speeding Bullet|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Feint - Defiant (feat. Laura Brehm)|feint-defiant|Feint feat. Laura Brehm – Defiant|71da352a-5a8d-489c-aba0-4f0b7548af4f
Final Fantasy VII - Let the Battles Begin|final-fantasy-vii-soundtrack|植松伸夫 – Final Fantasy VII: Original Sound Track|7fab854c-8d2f-31f3-aa82-ad7cbf7532eb
Final Fantasy VII - Still More Fighting|final-fantasy-vii-soundtrack|植松伸夫 – Final Fantasy VII: Original Sound Track|7fab854c-8d2f-31f3-aa82-ad7cbf7532eb
First Wave|round-start-first-wave|Titan|
Five, Queen - We Will Rock You|five-queen-we-will-rock-you|Five + Queen – We Will Rock You|12fe0555-2b6e-36ae-9a4f-c9fead114a50
Flow Hero - Song of Hope|||
Fortnite - Electro Swing|||
Fortress Reel|round-start-fortress-reel|Titan|
Foster The People - Pumped Up Kicks (Bridge And Law Remix)|||
Galantis - No Money|galantis-no-money|Galantis – No Money|0c4e5989-d8c9-4cfb-ba64-820ee6159bef
Galaxy Collapse|||
God Rest Ye Merry, Gentlemen (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
Gryffin & ZOHARA - Remember|gryffin-zohara-remember|Gryffin with Zohara – Gravity|e55628cb-732b-4fda-8dbc-d34de6fafade
Halcyon - Runaway (feat. Valentina Franco)|halcyon-runaway|Halcyon feat. Valentina Franco – Runaway|a45bdce3-0b1c-43d9-8563-f7619b5e626c
Hatsune Miku - 10th Anniversary Song ハンドメイドアニバーサリー|||
Hatsune Miku - Love Words|||
Hatsune Miku - Po Pi Po|||
Hella Maker - Dope Vibe|||
Icona Pop - All Night (TheFatRat Remix)|icona-pop-all-night|Icona Pop & TheFatRat – All Night (TheFatRat Remix)|96217997-e2a0-466b-807c-2becf23e3890
Initial D - Deja Vu|initial-d-deja-vu|Dave Rodgers – Deja Vu|e0696583-7d9e-499c-84d1-4018b58954c8
Intruder Alert|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Iron Man 3 - Attack On 10880 Malibu Point|iron-man-3-attack-on-10880-malibu-point|Brian Tyler – Iron Man 3|3d44b554-1511-4c5c-b42e-61d9c21dc64a
Jager - I won't fall apart|||
Jai Wolf - Lost feat. Chelsea Jade (Midnight Kids Remix)|jai-wolf-lost-feat-chelsea-jade|Jai Wolf feat. Chelsea Jade – Lost Remixes|56bc49c0-46c8-4757-b6e3-daff3f5aaccd
JAM Project - THE HERO|jam-project-the-hero|JAM Project – THE HERO !! 〜怒れる拳に火をつけろ〜|50d34e2e-30e0-4a6c-8641-816a9e0e0c25
JAM Project - THE HERO (Live at Yokohama Arena)|||
Jim Yosef & Anna Yvette - Linked|jim-yosef-anna-yvette-linked|Jim Yosef & Anna Yvette – Linked|e63031c7-5ec9-426d-8e5c-e8a3ebd49e00
Jingle Bells (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
Joy to the World (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
KAMPAI - Bubble Tea (feat. MYLK)|||
Kazotsky Kick|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Kbubs - Love Again|||
Kingdom Hearts - Working Together|kingdom-hearts-working-together|下村陽子 – Kingdom Hearts II Original Soundtrack|006cf2bf-1f1f-3323-b37f-8a92478b208f
Kiyoshi Hikawa - Genkai Toppa x Survivor|kiyoshi-hikawa-genkai-toppa-survivor|氷川きよし – Genkai Toppa x Survivor|3cbc93aa-a911-425b-bb65-fcd6b964ee25
Krys Talk - Fly Away|krys-talk-fly-away|Krys Talk – Fly Away|11d830de-08fb-4299-9e9e-799bb71fc1d0
Kurtis Simmons - Change The View (Xyno Remix)|||
Kygo ft. Parson James - Stole the show|kygo-ft-parson-james-stole-the-show|Kygo feat. Parson James – Stole the Show|b952a681-1de0-40bf-b124-f2f9ff15d923
Kyrrin - Euphoria|kyrrin-euphoria|Kyrrin – Odyssey & Euphoria|b7872958-6e52-4a34-ac06-7f8d11ef0211
Last Wave|round-start-last-wave|Titan|
Laszlo - Fall To Light|laszlo-fall-to-light|Laszlo – Fall To Light|7afea018-6a7d-461c-afa6-7f3777469bce
Like a Butterfly, Like a Bee|like-a-butterfly-like-a-bee|POPHOLIC – Yakuza 0 Soundtrack|d273ad4c-18ee-4e55-9675-5e034e66379c
lol - Power of the Dream (Fairy Tail: Final Season OP 1)|lol-power-of-the-dream|lol-エルオーエル- – lml|59d134e9-289c-4ff6-87a1-02cb401cd675
Lucas & Steve - Where Have You Gone (Anywhere)|lucas-steve-where-have-you-gone|Lucas & Steve – Letters to Remember|121b18a4-4804-4b0b-8341-ca9bfa9d9350
Luis Fonsi ft. Daddy Yankee - Despacito|luis-fonsi-ft-daddy-yankee-despacito|Luis Fonsi – Despacito|72dc54da-3cc9-4191-b092-b574437a0de5
Maroon 5 - Lucky Strike|maroon-5-lucky-strike|Maroon 5 – Overexposed|ed3c55b6-e49d-4d4e-a338-62b823b1e2d4
Martin Garrix & Pierce Fulton feat. Mike Shinoda - Waiting For Tomorrow|martin-garrix-pierce-fulton-feat-mike-shinoda-waiting-for-to|Martin Garrix & Pierce Fulton feat. Mike Shinoda – Waiting for Tomorrow|aec0e4fb-75c6-475e-8ba9-f1c0886a24ad
Martin Garrix ft. Bebe Rexha - In The Name Of Love|martin-garrix-ft-bebe-rexha-in-the-name-of-love|Martin Garrix & Bebe Rexha – In the Name of Love|8c2d5fc1-8c6e-4c41-b131-c155816d696c
Max Vanfleet - Under The Same Sky (feat. Scarlett)|||
Medic!|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Melodie|||
Mighty Switch Force 2 OST - Track 09 - Dalmatian Station|mighty-switch-force-2-ost-track-09-dalmatian-station|Jake Kaufman – Mighty Switch Force! 2: Official Soundtrack|f7a938c0-b3b8-4f36-a258-10a9430389b2
MLP - Art of the Dress|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - At the Gala|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Babs Seed|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic, Season 3|66cbf413-9d9b-4847-b3d5-284b2935454b
MLP - Becoming Popular|mlp-friendship-is-magic-2|Daniel Ingram – My Little Pony: Songs of Friendship and Magic|31e58c47-98a9-45d6-8ba1-7fc8569acc4e
MLP - Crusaders Go Crusading|||
MLP - Cupcakes|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Cutie Mark Crusaders Theme|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Evil Enchantress|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Find a Pet|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship Is Magic, Seasons 1+2|a4491092-af30-433c-8668-6ce64a2bf4e8
MLP - Friendship is Magic|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Giggle at the Ghosties|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship Is Magic – Season 1|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Hop, Skip and Jump Beta|||
MLP - Hush Now Quiet Now|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Pinkie's Parasprite Polka|||
MLP - Poney Pokey|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - Singing Telegram|||
MLP - Smile Smile Smile|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship Is Magic, Seasons 1+2|a4491092-af30-433c-8668-6ce64a2bf4e8
MLP - So Many Wonders|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - The Best Place For Me|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship Is Magic, Seasons 1+2|a4491092-af30-433c-8668-6ce64a2bf4e8
MLP - Twilight Is My Bestest Friend|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship Is Magic, Seasons 1+2|a4491092-af30-433c-8668-6ce64a2bf4e8
MLP - Winter Wrap Up|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship is Magic|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
MLP - You've Got To Share|mlp-friendship-is-magic|Daniel Ingram – My Little Pony: Friendship Is Magic – Season 1|f4bdcef4-a4a7-4c0f-9de8-96c2d19a0a90
Moby - Extreme Ways|moby-extreme-ways|Moby – Extreme Ways|05778673-1552-3210-b1eb-d8270bb8f89e
More Gun|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
My Hero Academia OST - You Say Run|my-hero-academia-ost-you-say-run|林ゆうき – TVアニメ『僕のヒーローアカデミア』オリジナル・サウンドトラック|c1ccdb07-0b9e-4356-907d-82371ef8439b
Neko Hacker - Night Sky feat. Mashilo & ichika|neko-hacker-night-sky-feat-mashilo-ichika|Neko Hacker feat. ましろ & ichika – Neko Hacker|bc6ed396-b26f-4575-b283-82aad0d0ab95
Nitro Fun & Desso Feat. Brenton Mattheus - Believe (Kraedt Remix)|||
NIVIRO - Gravityless (Original Mix)|niviro-gravityless|NIVIRO – Gravityless|86f101d3-5078-4045-8e45-fde246b1dbaa
NIVIRO - The Ghost (Original Mix)|niviro-the-ghost|NIVIRO – The Ghost|c730a894-b1ea-4427-ad16-617fbba09071
No Game No Life -  The King's Plan|||
Nuclear Fusion|||
O Christmas Tree (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
Oneshot Ost - Niko And The World Machine|oneshot-soundtrack|Nightmargin (Casey Gu) ft. Eliza Velasquez and Michael Shirt – OneShot Soundtrack|14c8866c-d7ae-4ab3-8926-7f97fbc7ae77
OneShot OST - On Little Cat Feet|oneshot-soundtrack|Nightmargin (Casey Gu) ft. Eliza Velasquez and Michael Shirt – OneShot Soundtrack|14c8866c-d7ae-4ab3-8926-7f97fbc7ae77
Overwatch - Main Theme|||
Owl City - Fireflies|owl-city-fireflies|Owl City – Fireflies|c8e85646-7037-4eee-a578-af3628a16007
Phantom Sage - Silence (feat. Byndy)|phantom-sage-silence|Phantom Sage feat. Byndy – Crescent Moon|ac61362b-5663-49b8-8610-ef366850820a
Playing With Danger|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Pluto|||
Pokémon - Pokémon Center Theme|||
Porter Robinson - Sad Machine (Didrick & Ember Island Cover)|porter-robinson-sad-machine|Didrick & Ember Island – Sad Machine|808fd2b8-0f01-4b11-be9e-54c52293a3f3
ProleteR - April Showers|proleter-april-showers|ProleteR – Curses From Past Times|86ac3ebd-2fee-49f7-a249-ddc6553970dd
Pure 100 - Apollo (ft. Cenji & Juu)|||
Queen - Bohemian Rhapsody|queen-bohemian-rhapsody|Queen – A Night at the Opera|6b47c9a0-b9e1-3df9-a5e8-50a6ce0dbdbd
Queen - Bohemian Rhapsody Mk.II|||
Queen - Don't Stop Me Now|queen-dont-stop-me-now|Queen – Don’t Stop Me Now|2ba955d7-084c-40d8-81e5-e4c2a712482b
Razihel & Fareoh - Forever|||
Reach for the Moon, Immortal Smoke|||
Reeck & Mathsen - Feeling You|||
Rent - Rent|||
Rhythm Heaven Fever - Karate Man 2 (JP)|rhythm-heaven-fever-karate-man-2|つんく♂, 米政美, 後田信二 & 伊藤明日香 – Rhythm Heaven Fever Complete Music Collection|f2a7a60f-0804-4a13-9b98-09fbad51ea53
Right Behind You|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Robocop Soundtrack - Title Card|robocop-soundtrack-title-card|Pedro Bromfman – Robocop|deca815f-b552-464d-9a0f-de38bdec1314
RUQOA - Utopia|||
Sandman Victory|||
SHERLOCK - 06 Pursuit (Series 1 Soundtrack)|sherlock-soundtrack|David Arnold and Michael Price – Sherlock: Original Television Soundtrack Music From Series One|df2e0226-4776-47a8-afa0-8dca44ef0574
Shinedown - I'm Alive|shinedown-im-alive|Shinedown – Avengers Assemble: Music From and Inspired by the Motion Picture|3ef760ac-cc44-4f70-8012-754e32658a76
Shonlock - I Like To Win|shonlock-i-like-to-win|Shonlock – A Night to Remember|4e54a0e3-d32a-418b-93c2-add9156cffeb
Silent Night (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
Skillet - Hero|skillet-hero|Skillet – Awake|f2b45cd0-d840-4723-b503-30c56e4a56f3
SKRILLEX - Bangarang feat. Sirah|skrillex-bangarang-feat-sirah|Skrillex feat. Sirah – Bangarang|3ae5b332-927b-466f-a966-b36705f05815
Skyfarmer - Voices|||
Spirited Away - One Summer's Day|spirited-away-one-summers-day|久石譲 – 千と千尋の神隠し サウンドトラック|dc1f9d7d-9a98-3f2c-83aa-c16dbb4a9ae1
Sub Focus feat. Kele - Turn It Around|sub-focus-feat-kele-turn-it-around|Sub Focus feat. Kele – Torus|5ca8a4ba-7404-41f1-87c0-c3c5e5673985
Sub.Sound - Bring it Back|||
Sub.Sound - Flying High|||
Synthion - Comet|synthion-comet|Synthion – Bright Green|f61109af-f14a-4666-8624-bf2c74fb0c81
Synthion - Promise|synthion-promise|Synthion – Promise|1964db67-f695-4f71-af1b-6d60885d8377
Tank Wave|round-start-tank-wave|Titan|
Team Fortress 2|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Team Fortress 2 - Intruder Alert|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Team Fortress 2 - Main Theme|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Team Fortress 2 - Rise Of The Living Bread|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
Team Fortress 2 - Robot!|team-fortress-2-soundtrack|Valve Studio Orchestra – Fight Songs: The Music of Team Fortress 2|32611612-0468-4b1a-bf88-5862b87dc78e
The First Noel (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
The Good The Bad The Weird - Dont Let Me Be Misunderstood|the-good-the-bad-the-weird-dont-let-me-be-misunderstood|달파란 & 장영규 – The Good, The Bad, The Weird|bab7591e-274a-4bd1-abdd-e0341b7181cd
The Lost Tune||Titan|
The Pretender|||
The Silent Partner - Hot Heat|||
The Talos Principle - Damjan Mravunac|the-talos-principle-damjan-mravunac|Damjan Mravunac – The Talos Principle|a467f294-b83f-4ee8-bddd-0a24db80e39c
TheFatRat - Mayday|thefatrat-mayday|TheFatRat feat. Laura Brehm – MAYDAY|33a7f541-9d73-47e9-8a7e-a061d38e2e7d
TheFatRat - Monody|thefatrat-monody|TheFatRat feat. Laura Brehm – Monody|5af8746a-a8ad-4618-974d-2734116dd3af
Thomas Newman - Breadcrumbs|thomas-newman-breadcrumbs|Thomas Newman – Skyfall: Original Motion Picture Soundtrack|8a42702f-9573-4efd-9de7-fc8e8a80ba74
Tiësto & Sevenn - BOOM|tiesto-sevenn-boom|Tiësto & Sevenn – BOOM|d5509f87-42a5-4272-885e-5172cc28ab1c
Tom Jones - It's Not Unusual|tom-jones-its-not-unusual|Tom Jones – It’s Not Unusual|038205d0-fd26-3d85-a4a0-257caba83be7
Touhou - Bad Apple|touhou-bad-apple|Alstroemeria Records feat. nomico – Lovelight|8ef0427c-bd47-360b-b2f7-63f88eff7960
Trifecta - Brian Tyler|trifecta-brian-tyler|Brian Tyler – Now You See Me 2|db250ae2-b22b-4583-b478-14ff08401b05
Triple H 17th WWE Theme Song - The Game|||
True Blue|||
Turn it Up|||
Tyron Hapi - Anyway (feat. Mimoza) [Nightcore]|||
Undertale - Hopes and Dreams|undertale-soundtrack|Toby Fox – UNDERTALE|f98e6631-f10a-40e0-953e-c9b32ab18570
Undertale - Megalovania|undertale-soundtrack|Toby Fox – UNDERTALE|f98e6631-f10a-40e0-953e-c9b32ab18570
Uplink & Outlaw Rogue - Up to Me|||
Verdi - Requiem|||
Virtual Riot - Energy Drink|virtual-riot-energy-drink|Virtual Riot – Energy Drink|9bc8fbc6-9d88-4197-8f50-132ea05dc7a5
WANNA ONE - PICK ME|wanna-one-pick-me|Wanna One – 1x1=1 (TO BE ONE)|b6f424f5-eff7-4bb1-b3e7-872376bdcf8c
We Wish You a Merry Christmas|||
We Wish You a Merry Christmas (Titan Christmas 2026)|titan-christmas-2026|Titan Christmas 2026|
Welshly Arms - Legendary|welshly-arms-legendary|Welshly Arms – No Place is Home|a943fb15-5126-46c8-a195-f2a84b7ac80f
What Does Animals Say|||
Zedd - Beautiful Now|zedd-beautiful-now|Zedd feat. Jon Bellion – Beautiful Now|b0e812a9-6d87-452e-8823-7882f99c5d4f
Zedd, Alessia Cara - Stay|zedd-alessia-cara-stay|Zedd & Alessia Cara – Stay|a6d8b4b1-fe75-4067-93db-5656b6d6aac2
ガリレオ  vs. 知覚と快楽の螺旋|galileo-soundtrack|井上鑑 – 「ガリレオ」オリジナル・サウンドトラック|61dc27c1-cc11-41c7-8227-7d5d70f3de7d
글랜체크 60s Cardin|glen-check-60s-cardin|Glen Check – Haute Couture|32136921-f59e-43a2-8bfa-e3d64515c5de
범죄와의 전쟁 나쁜놈들 전성시대 ost 1982년|nameless-gangster-soundtrack|장기하와 얼굴들 – 범죄와의 전쟁: 나쁜놈들 전성시대 OST|20f7ff4f-6e1f-4ae0-a89d-9d00af4e31f5
선덕여왕 미실테마 - Spinziee|queen-seondeok-soundtrack|이윤정 – 선덕여왕 OST|692e0f99-faea-4797-b480-0c8acaa84af6
`;

export const MUSIC_COVERS: readonly MusicCover[] = LIST.trim()
	.split("\n")
	.map((line) => {
		const [song = "", cover = "", release = "", group = ""] = line.split("|");
		let status: MusicCover["status"] = "none";
		if (release) {
			status = group ? "matched" : "own";
		}
		return {
			cover: cover || null,
			link: group ? `https://musicbrainz.org/release-group/${group}` : null,
			release,
			song,
			status,
		};
	});
