// Browser mock (`?mock=late-results`): what a backup and a hit sound had to
// tell while the window was gone (src-tauri/src/content/queue/late.rs).
import type { Late } from "./late-results";

export const LATE: Late[] = [
	{
		code: "IO",
		done: null,
		message: "There isn't enough space on the drive.",
		what: "backup",
	},
	{
		ended: {
			code: null,
			done: {
				id: 9001,
				kind: "choose",
				options: [
					{ folder: "", id: "bell.wav", name: "bell.wav", seconds: 0.4 },
					{ folder: "", id: "chime.wav", name: "chime.wav", seconds: 0.6 },
				],
				unusable: 0,
			},
			message: null,
		},
		id: 9001,
		name: "Small Bells",
		sound: "hit",
		what: "sound",
	},
];
