// Says what a mod, a hit or kill sound, or a backup had to tell while no page
// was loaded (lib/late-results.ts), and opens the question it still has.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";

import { backupText, restoreText } from "../lib/backup-run";
import { installedText } from "../lib/gamebanana";
import { type Late, lateProblem, takeLate, useLate } from "../lib/late-results";
import { askParts } from "../lib/mod-install";
import { keys } from "../lib/queries";
import { askSound, useSoundUse } from "../lib/sound-use";

type LateMod = Extract<Late, { what: "mod" }>;
type LateSound = Extract<Late, { what: "sound" }>;

const named = ({ id, name }: LateMod | LateSound) => ({
	id,
	name: name ?? "GameBanana",
});

function tellMod(late: LateMod) {
	const { done } = late.ended;
	const mod = named(late);
	if (done?.kind === "choose") {
		askParts(mod, done);
	} else if (done) {
		toast.success(installedText(mod.name, done));
	}
}

/** What it says when it worked. */
function savedText(late: Exclude<Late, LateMod | LateSound>): string | null {
	if (late.what === "backup") {
		return late.done && backupText(late.done);
	}
	return late.done && restoreText(late.done);
}

export function LateResults() {
	const waiting = useLate();
	const client = useQueryClient();
	const { finish } = useSoundUse();

	const tellSound = (late: LateSound) => {
		const { done } = late.ended;
		if (done?.kind === "choose") {
			askSound(late.sound, named(late), done);
		} else if (done) {
			finish(late.sound, named(late));
		}
	};

	const tell = (late: Late) => {
		const problem = lateProblem(late);
		if (problem) {
			toast.error(problem);
		} else if (late.what === "mod") {
			tellMod(late);
		} else if (late.what === "sound") {
			tellSound(late);
		} else {
			const text = savedText(late);
			if (text) {
				toast.success(text);
			}
		}
	};

	// `takeLate` hands each one out once, however often this runs.
	useEffect(() => {
		if (waiting.length === 0) {
			return;
		}
		for (const late of takeLate()) {
			tell(late);
		}
		client.invalidateQueries({ queryKey: keys.custom });
		client.invalidateQueries({ queryKey: keys.content });
	});
	return null;
}
