// The builder's last step in the launcher: titan.tf builds the HUD and the
// launcher puts it into TF2, or saves it as a file. While TF2 runs the button
// waits and wakes up by itself; the HUD stays in the builder.
import type { FinishedHud } from "@hype/site/components/tf2/hud/hud-builder";
import { layoutNotes } from "@hype/site/lib/tf2/hud/install-notes";
import { layoutFileName, layoutText } from "@hype/site/lib/tf2/hud/layout-file";
import { fontName } from "@hype/site/lib/tf2/hud/look";
import { Button } from "@hype/ui/components/button";
import {
	CrosshairIcon,
	FileDownIcon,
	PackagePlusIcon,
	SaveIcon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { designOf, makingRoom } from "../lib/hud-design";
import { makesRoom, type PlanCheck } from "../lib/huds";
import { keys, useCommand, useTf2Running } from "../lib/queries";
import { errorCode, pickZip } from "../lib/tauri";
import { Check, gameCheck } from "./hud-window";

const LAYOUT_FILE = ".titan-hud.json";

const RUNNING: PlanCheck = {
	text: "Close TF2 to install. Your HUD is kept here, ready to go in.",
	title: "TF2 is running",
	tone: "stop",
};
const GOES_IN: PlanCheck = {
	text: "In a folder of its own. Nothing else in TF2 is touched.",
	title: "Goes into TF2's custom folder",
	tone: "ok",
};

export function HudInstallStep({
	fonts,
	inUse,
	layout,
	onSaveLayout,
	onShow,
	shown,
}: FinishedHud & {
	inUse: readonly string[];
	onSaveLayout: () => void;
	onShow: () => void;
}) {
	// The layout TF2 has now: a change after it can be installed again.
	const [installed, setInstalled] = useState<string | null>(null);
	/** From the click on: reading the design comes before the install. */
	const [installing, setInstalling] = useState(false);
	const running = useTf2Running(shown).data;
	const { name } = layout;
	const install = useCommand(
		"install_built_hud",
		[keys.custom, keys.content, keys.tf2Running],
		// TF2 started meanwhile: the check above the button says it.
		{ quiet: (error) => errorCode(error) === "GAME_RUNNING" }
	);
	const save = useCommand("save_built_hud", [], {
		success: () => `Saved ${name} as a file.`,
	});
	const text = layoutText(layout);
	const others = makingRoom(inUse, name);
	const missing = fonts.missing(layout);
	const blocked = missing.length > 0 || installing || save.isPending;

	const put = async () => {
		setInstalling(true);
		try {
			const design = await designOf(text, fonts.uploads(layout));
			// useCommand has already said what went wrong. Also on another page by
			// then, the player hears how it ended.
			const done = await install.mutateAsync({ design }).then(
				() => true,
				() => false
			);
			if (done) {
				setInstalled(text);
				toast.success(
					others.length > 0
						? `${name} is in use. Parked: ${others.join(", ")}.`
						: `${name} is in use.`
				);
			}
		} finally {
			setInstalling(false);
		}
	};
	const saveFile = async () => {
		const dest = await pickZip(
			true,
			layoutFileName(layout).replace(LAYOUT_FILE, ".zip")
		);
		if (dest) {
			const design = await designOf(text, fonts.uploads(layout));
			save.mutate({ design, dest });
		}
	};

	return (
		<>
			{missing.length > 0 ? (
				<p className="text-destructive text-sm" role="alert">
					Upload {missing.map(fontName).join(", ")} again under Look, or remove{" "}
					{missing.length === 1 ? "it" : "them"}, to build this HUD.
				</p>
			) : null}
			{installed === text ? (
				<>
					<ul>
						<Check
							text="TF2 loads it the next time the game starts."
							title={`${name} is in use`}
							tone="ok"
						/>
					</ul>
					<Button className="w-full" onClick={onShow} size="lg">
						<CrosshairIcon />
						Open My HUDs
					</Button>
				</>
			) : (
				<>
					<ul className="space-y-2">
						{running ? <Check {...RUNNING} /> : null}
						{running === null ? <Check {...gameCheck(null)} /> : null}
						<Check {...GOES_IN} />
						{makesRoom(others).map((check) => (
							<Check key={check.title} {...check} />
						))}
					</ul>
					<Button
						className="w-full"
						disabled={blocked || running === true}
						onClick={put}
						size="lg"
					>
						<PackagePlusIcon />
						{installing ? "Installing" : "Install in TF2"}
					</Button>
				</>
			)}
			<div className="flex flex-wrap gap-2">
				<Button
					className="flex-1"
					disabled={blocked}
					onClick={saveFile}
					variant="secondary"
				>
					<SaveIcon />
					{save.isPending ? "Saving" : "Save as file"}
				</Button>
				<Button className="flex-1" onClick={onSaveLayout} variant="secondary">
					<FileDownIcon />
					Save layout
				</Button>
			</div>
			<div className="space-y-1 text-muted-foreground text-sm">
				{layoutNotes(layout).map((note) => (
					<p key={note}>{note}</p>
				))}
			</div>
		</>
	);
}
