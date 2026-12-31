import { SPRAYS } from "./sprays";
import type { DownloadPicture, DownloadSection } from "./types";

/** Where the collage pictures live in `public/`, one folder per download. */
export const ART_DIR = "/downloads/art";

/**
 * A collage picture: `<dir>/<file>.webp` and its `-thumb.webp` copy (half
 * size), cut from real screenshots, the mod's own files or the brand kit.
 */
const pic = (
	dir: string,
	file: string,
	alt: string,
	extra: Partial<DownloadPicture> = {}
): DownloadPicture => ({
	alt,
	height: 900,
	src: `${ART_DIR}/${dir}/${file}.webp`,
	thumb: `${ART_DIR}/${dir}/${file}-thumb.webp`,
	width: 1600,
	...extra,
});

/**
 * Static catalogue ported from downloads.php + accounts portal downloads.php.
 * Titan's own content is no longer a manual download: the GitHub DLC, the
 * Ultimate DLC and the file-host mirrors were retired on 11 Dec 2026. It
 * comes in game from the servers, or ahead of time from Titan Launcher (the
 * launcher banner above the catalogue).
 */
export const SECTIONS: DownloadSection[] = [
	{
		items: [
			{
				art: [
					pic(
						"titan-content",
						"glow",
						"A Titan custom effect swirling around a robot"
					),
					pic(
						"titan-content",
						"crowd",
						"Titan custom effects floating over a wave"
					),
					pic(
						"titan-content",
						"fire",
						"Robots in a room full of Titan custom fire"
					),
					pic(
						"titan-content",
						"ice",
						"A robot Heavy in a Titan custom ice effect"
					),
					pic("titan-content", "village", "A wave in a village square"),
				],
				description:
					"Titan's custom item sounds, models, particles and maps. They download by themselves when you join a Titan server and update the same way. Titan Launcher installs them ahead of time, so joining is quick.",
				icon: "core",
				install: [
					"In TF2, open Options, then Multiplayer, and set custom downloads to Allow all custom files from server.",
					"Join any Titan server. The content downloads while you connect.",
					"Or install Titan Launcher for Windows or Mac from the top of this page to get it all before you join. It also keeps it up to date.",
				],
				links: [["Find a server", "/servers"]],
				name: "Titan content",
			},
		],
		title: "Game content",
	},
	{
		items: [
			{
				art: [
					pic(
						"android",
						"play",
						"Three pages of the phone app: Me, the server list and the forum"
					),
					pic(
						"android",
						"items",
						"Three pages of the phone app: the lottery, the Market and the inventory"
					),
				],
				description:
					"titan.tf as an app for Android phones: see who is playing, trade, buy and sell on the Market, read the forum, and join giveaways and events. Sign in with Steam, like on the website. Free, for Android 7 or newer. It cannot send notifications yet, and there is no iPhone app.",
				icon: "brand",
				install: [
					"Open this page on your phone and tap Download for Android.",
					"Open the file. If Android asks, allow your browser to install apps.",
					"Tap Install, open the app and sign in with Steam.",
				],
				links: [
					[
						"Download for Android",
						"https://github.com/titantf/titan/releases/download/android-v1.0.1/titan-tf-1.0.1.apk",
					],
					[
						"Release notes",
						"https://github.com/titantf/titan/releases/tag/android-v1.0.1",
					],
				],
				name: "titan.tf for Android",
				released: "31 Dec 2026",
			},
		],
		title: "Phone app",
	},
	{
		items: [
			{
				art: [
					pic(
						"mvm-hud",
						"enhanced",
						"The Enhanced MvM Upgrade HUD open at an upgrade station"
					),
					pic(
						"mvm-hud",
						"classic",
						"The Enhanced MvM Upgrade HUD in the classic TF2 look",
						{ caption: "Classic" }
					),
					pic(
						"mvm-hud",
						"machine-attacks",
						"The Enhanced MvM Upgrade HUD in the Machine Attacks look",
						{ caption: "Machine Attacks" }
					),
				],
				description:
					"The upgrade HUD to use on Machine Attacks now. It has room for the long upgrade lists of the newer maps and comes in two looks: classic TF2 and Machine Attacks. Made by kamuixmod.",
				icon: "mvm-hud",
				links: [["GameBanana", "https://gamebanana.com/mods/425789"]],
				name: "Enhanced MvM Upgrade HUD",
				released: "4 Feb 2023",
			},
			{
				art: [
					pic(
						"premium-hud",
						"upgrades",
						"The Premium Upgrades HUD's upgrade list",
						{ height: 720, width: 1280 }
					),
					pic(
						"premium-hud",
						"list",
						"The Premium Upgrades HUD with a long list of upgrades",
						{ height: 720, width: 1280 }
					),
					pic(
						"premium-hud",
						"station",
						"The Premium Upgrades HUD at an upgrade station",
						{ height: 720, width: 1280 }
					),
				],
				description:
					'The older "Blue Moon Update" HUD for Machine Attacks premium upgrades. Keep it only for older maps.',
				links: [["GameBanana", "https://gamebanana.com/dl/377913"]],
				icon: "upgrades",
				name: "Machine Attacks Premium Upgrades HUD v4.1",
				released: "30 Mar 2018",
			},
			{
				art: [
					pic(
						"particles",
						"rings",
						"A reduced robot effect: red rings in a dark room"
					),
					pic("particles", "flash", "A shot with the reduced effects"),
					pic(
						"particles",
						"map",
						"A Machine Attacks room with the reduced effects"
					),
				],
				description:
					"Reduces particle effects in Machine Attacks for better performance.",
				links: [["GameBanana", "https://gamebanana.com/mods/395747"]],
				icon: "particles",
				name: "Machine Attacks Particle Reduction Mod",
				released: "13 Aug 2022",
			},
			{
				art: [
					pic(
						"mysthud",
						"banner",
						"The mysthud banner: the HUD's health and ammo numbers on a dark background",
						{ height: 500 }
					),
					pic(
						"mysthud",
						"colours",
						"mysthud's number colours: health, overhealed, hurt, ammo and damage dealt",
						{ ground: { color: "#0b0d11" }, height: 288 }
					),
				],
				artLayout: "stack",
				description: "A clean, minimal TF2 HUD.",
				links: [
					[
						"Download",
						"https://github.com/titantf/mysthud/releases/latest/download/mysthud.zip",
					],
					["Website", "https://mysthud.titan.tf"],
				],
				icon: "hud",
				name: "mysthud",
			},
		],
		title: "UI",
	},
	{
		items: [
			{
				art: [
					pic(
						"brand",
						"icon",
						"The Titan app icon: the sword on a Titan blue tile"
					),
					pic("brand", "lockup-ink", "The Titan lockup in ink on Titan blue", {
						ground: { color: "#4bdefe", middle: true },
					}),
					pic("brand", "lockup-white", "The Titan lockup in white on black", {
						ground: { color: "#000", middle: true },
					}),
					pic(
						"brand",
						"wallpaper-blue",
						"A Titan blue wallpaper with the sword"
					),
					pic(
						"brand",
						"wallpaper-black",
						"A black wallpaper with the white sword"
					),
				],
				description:
					"The Titan sword, app icons, lockups, colours and wallpapers, with usage notes. Older and seasonal logos are in the old press kit.",
				links: [
					["Brand kit", "/brand"],
					[
						"Old press kit",
						"https://www.dropbox.com/sh/7tz5o6cy5912kkv/AACzrSHxziykO98DD8uYliT1a?dl=0",
					],
				],
				icon: "brand",
				name: "Brand Kit",
			},
		],
		title: "Branding",
	},
	{ items: SPRAYS, title: "Sprays" },
	{
		items: [
			{
				art: [
					pic("image-pack", "team", "Titan players crowding a room"),
					pic(
						"image-pack",
						"blast",
						"A huge explosion with a 205,568 damage number"
					),
					pic(
						"image-pack",
						"bunny",
						"Players in bunny costumes on a snowy map"
					),
					pic(
						"image-pack",
						"rocks",
						"An explosion throwing rocks into the sky"
					),
					pic("image-pack", "snow", "A frying pan swing on a snowy map"),
				],
				description:
					"Every picture from the We Are Titan site: about 3,600 screenshots of Titan players, maps and moments.",
				links: [
					[
						"Download",
						"https://drive.google.com/file/d/13XwcXRZdN0ZhZaaQZH5eJNUGXADBXzB3/view?usp=sharing",
					],
				],
				icon: "images",
				name: "We Are Titan Image Pack",
				released: "28 Aug 2021",
			},
			{
				art: [
					pic(
						"main-menu",
						"2fort",
						"Titan players watching a film in a cinema",
						{ caption: "2Fort" }
					),
					pic(
						"main-menu",
						"gravelpit",
						"Titan players at night under street lamps",
						{ caption: "Gravel Pit" }
					),
					pic("main-menu", "upward", "Titan players at a long dinner table", {
						caption: "Upward",
					}),
					pic(
						"main-menu",
						"mvm",
						"A player in a Santa hat in a chair before a wall of screens",
						{ caption: "Mann vs. Machine" }
					),
				],
				description:
					"Swaps TF2's four main menu backgrounds (2Fort, Gravel Pit, Upward and Mann vs. Machine) for Titan scenes made in SFM by AstralFaif, ported by myst. Custom HUDs with their own main menu hide them.",
				links: [
					[
						"Download",
						"https://drive.google.com/file/d/1gx81F3pKmX5dtjvTXm2cd3s6N3PFL02e/view?usp=sharing",
					],
				],
				icon: "menu",
				name: "Main Menu Backgrounds Mod",
				released: "29 Aug 2021",
			},
		],
		title: "Miscellaneous",
	},
];
