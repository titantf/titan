import { EXTERNAL_LINKS } from "@/lib/legacy-redirects";

import { SPRAYS } from "./sprays";
import type { DownloadSection } from "./types";

/** Static catalogue ported from downloads.php + accounts portal downloads.php. */
export const SECTIONS: DownloadSection[] = [
	{
		items: [
			{
				description:
					"Custom item sounds, particles and models used on the servers. Join the Content Distributor server once to download it automatically, or install it manually.",
				links: [
					["One-step install", "steam://connect/download.titan.tf:11111"],
					["Manual download", EXTERNAL_LINKS.content],
				],
				icon: "core",
				name: "Titan DLC / Content Pack",
			},
			{
				description: "Every optional content pack bundled together.",
				links: [["Download", EXTERNAL_LINKS.ucp]],
				icon: "ultimate",
				name: "Ultimate DLC Pack",
			},
		],
		title: "DLC",
	},
	{
		items: [
			{
				description:
					"The upgrade HUD to use on Machine Attacks now. It has room for the long upgrade lists of the newer maps and comes in two looks: classic TF2 and Machine Attacks. Made by kamuixmod.",
				icon: "mvm-hud",
				links: [["GameBanana", "https://gamebanana.com/mods/425789"]],
				name: "Enhanced MvM Upgrade HUD",
				released: "4 Feb 2023",
			},
			{
				description:
					'The older "Blue Moon Update" HUD for Machine Attacks premium upgrades. Keep it only for older maps.',
				links: [
					["GameBanana", "https://gamebanana.com/dl/377913"],
					[
						"Dropbox",
						"https://www.dropbox.com/s/5s9y3slamdn4vw7/premium_upgrade_hud_for_machine_att_6b9c9.rar?dl=0",
					],
					[
						"Google Drive",
						"https://drive.google.com/open?id=1UfRiPRcVuzSHepAGogvgqSdUpU6wl6QG",
					],
					[
						"Mediafire",
						"http://www.mediafire.com/file/qbbq6jhse07kcve/premium_upgrade_hud_for_machine_att_6b9c9.rar",
					],
				],
				icon: "upgrades",
				name: "Machine Attacks Premium Upgrades HUD v4.1",
				released: "30 Mar 2018",
			},
			{
				description:
					"Reduces particle effects in Machine Attacks for better performance.",
				links: [["GameBanana", "https://gamebanana.com/mods/395747"]],
				icon: "particles",
				name: "Machine Attacks Particle Reduction Mod",
				released: "13 Aug 2022",
			},
			{
				description: "A clean, minimal TF2 HUD.",
				links: [
					["Download", "https://github.com/my3t/mysthud2/archive/master.zip"],
					["Website", "https://mysthud2.titan.tf"],
				],
				icon: "hud",
				name: "mysthud2",
			},
		],
		title: "UI",
	},
	{
		items: [
			{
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
				description: "Wallpapers and artwork from the community.",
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
				description: "Replaces the TF2 main menu backgrounds.",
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
