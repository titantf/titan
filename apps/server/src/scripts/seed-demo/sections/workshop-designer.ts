// Item Designer demo data: one submission per designed kind that has
// something to look at (a name tag, the dyes, the eight text kinds) and two
// sounds, one of them accepted so staff see the "For the game" box. The
// sounds are short tunes generated here and written with the designer's own
// WAV encoder: no binary files in the repository.
import { randomUUID } from "node:crypto";

import { encodeWavPcm16, sineWave } from "@hype/contracts/wav";
import type { DesignerKindId } from "@hype/contracts/workshop-designer";

import type { Seeder, SeedUser } from "../context";

/** Notes played one after the other, each with a short fade in and out. */
function tune(notes: number[], noteSeconds: number, sampleRate: number) {
	const perNote = Math.round(noteSeconds * sampleRate);
	const fade = Math.round(0.02 * sampleRate);
	const out = new Float32Array(perNote * notes.length);
	for (const [n, hz] of notes.entries()) {
		const note = sineWave(noteSeconds, sampleRate, hz, 0.6);
		for (let i = 0; i < perNote; i += 1) {
			const edge = Math.min(i, perNote - 1 - i);
			const gain = edge < fade ? edge / fade : 1;
			out[n * perNote + i] = (note[i] ?? 0) * gain;
		}
	}
	return out;
}

/** `POST /api/workshop/uploads/audio` as the designer sends it (multipart). */
async function uploadSound(
	s: Seeder,
	user: SeedUser,
	kind: DesignerKindId,
	wav: Uint8Array<ArrayBuffer>
): Promise<string | null> {
	const form = new FormData();
	form.set("kind", kind);
	form.set("file", new File([wav], "seed.wav", { type: "audio/wav" }));
	const res = await s.app.request("/api/workshop/uploads/audio", {
		body: form,
		headers: {
			cookie: user.cookie,
			"idempotency-key": randomUUID(),
			origin: s.origin,
		},
		method: "POST",
	});
	const body = (await res.json().catch(() => null)) as { id?: string } | null;
	if (res.status >= 400 || !body?.id) {
		s.log(`! POST /workshop/uploads/audio (${kind}) → ${res.status}`);
		return null;
	}
	return body.id;
}

interface Designed {
	author: string;
	designer: Record<string, unknown>;
	itemName: string;
	quality: string;
	title: string;
}

/** Text and colour kinds: what the designer's final step would send. */
const LOOKS: Designed[] = [
	{
		author: "u08",
		designer: {
			color: "ffd700",
			kind: "name-tag",
			tagAfterName: false,
			tagText: "The #4bdeffUnkillable",
		},
		itemName: "",
		quality: "Legendary",
		title: "Name Tag: The Unkillable",
	},
	{
		author: "u09",
		designer: { dyeBlu: "64e765", dyeRed: "ffa600", kind: "name-dye" },
		itemName: "Citrus Dye",
		quality: "Rare",
		title: "Citrus name dye",
	},
	{
		author: "u10",
		designer: { color: "ef4293", kind: "chat-dye" },
		itemName: "Bubblegum Chat",
		quality: "Uncommon",
		title: "Bubblegum chat dye",
	},
	{
		author: "u12",
		designer: { color: "4bdeff", kind: "prefix-divider", tagText: "»" },
		itemName: "Chevron Divider",
		quality: "Common",
		title: "Chevron prefix divider",
	},
	{
		author: "u13",
		designer: { color: "ffd700", kind: "hud-title", tagText: "Rocket Jumper" },
		itemName: "Hud Title: Rocket Jumper",
		quality: "Rare",
		title: "Hud title for jumpers",
	},
	{
		author: "u15",
		designer: {
			color: "64e765",
			kind: "join-message",
			tagText: "{name} kicked the door in",
		},
		itemName: "Door Kicker",
		quality: "Epic",
		title: "Join message: door kicker",
	},
	{
		author: "u16",
		designer: {
			color: "ffa600",
			kind: "leave-message",
			tagText: "{name} has left the building",
		},
		itemName: "Left the Building",
		quality: "Uncommon",
		title: "Leave message: left the building",
	},
	{
		author: "u17",
		designer: {
			color: "ffffff",
			kind: "join-team-message",
			tagText: "{name} now fights for {team}",
		},
		itemName: "Sworn In",
		quality: "Rare",
		title: "Join team message: sworn in",
	},
	{
		author: "u19",
		designer: {
			color: "ff4040",
			kind: "death-card",
			tagText: "You got lucky. It won't happen twice.",
		},
		itemName: "Sore Loser",
		quality: "Mythic",
		title: "Death card: sore loser",
	},
	{
		author: "u21",
		designer: { color: "4bdeff", kind: "spectator-tag", tagText: "GHOST" },
		itemName: "Ghost",
		quality: "Common",
		title: "Spectator tag: GHOST",
	},
	{
		author: "u22",
		designer: { color: "8a45ee", kind: "dead-tag", tagText: "RIP" },
		itemName: "Rest in Pieces",
		quality: "Epic",
		title: "Dead tag: RIP",
	},
];

const submit = (s: Seeder, item: Designed) =>
	s.attempt<{ id: string }>(
		s.user(item.author),
		"POST",
		"/workshop/submissions",
		{
			creator: true,
			description:
				"Made in the Item Designer. Tell me what you think of the colours.",
			designer: item.designer,
			itemName: item.itemName,
			itemRarity: item.quality,
			tags: ["Item Designer"],
			title: item.title,
			type: "Item",
		}
	);

export async function seedWorkshopDesigner(s: Seeder): Promise<void> {
	for (const item of LOOKS) {
		await submit(s, item);
	}

	// A battle call (1.2 s at 44.1 kHz) that stays pending, and round end
	// music (12 s at 22.05 kHz) that staff accept.
	const caller = s.user("u24");
	const callId = await uploadSound(
		s,
		caller,
		"battle-call",
		encodeWavPcm16(tune([440, 554, 659, 880], 0.3, 44_100), 44_100)
	);
	if (callId) {
		await submit(s, {
			author: caller.key,
			designer: { kind: "battle-call", uploadId: callId },
			itemName: "Charge Fanfare",
			quality: "Rare",
			title: "Battle call: charge fanfare",
		});
	}

	const composer = s.user("u25");
	const musicId = await uploadSound(
		s,
		composer,
		"rem",
		encodeWavPcm16(
			tune(
				[
					523, 659, 784, 1047, 784, 659, 523, 659, 784, 1047, 784, 659, 587,
					740, 880, 1175, 880, 740, 587, 740, 880, 1175, 1319, 1047,
				],
				0.5,
				22_050
			),
			22_050
		)
	);
	if (musicId) {
		const created = await submit(s, {
			author: composer.key,
			designer: { kind: "rem", uploadId: musicId },
			itemName: "Victory Lap",
			quality: "Legendary",
			title: "Round end music: victory lap",
		});
		if (created?.id) {
			await s.attempt(
				s.user("u01"),
				"POST",
				`/workshop/submissions/${created.id}/accept`
			);
		}
	}
}
