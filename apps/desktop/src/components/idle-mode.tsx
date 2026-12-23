import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { PlayIcon, SquareIcon } from "lucide-react";

import { usePlay } from "../lib/game-run";
import { idleOptions } from "../lib/idle-mode";
import { SETTINGS } from "../lib/settings-index";
import { useIdleMode } from "../lib/use-idle-mode";
import { Dot } from "./page";
import { Row } from "./settings-rows";

/**
 * Settings → Game (#1211), the second way in beside PLAY's menu (#1505) and
 * on the same state: pick a titan server, Start runs TF2 text-only on it, and
 * while that TF2 runs the row shows it with Stop.
 */
export function IdleModeRow() {
	const play = usePlay();
	const idle = useIdleMode(play);
	const { busy, doubt, joinable, note, runningOn } = idle;
	const where = runningOn ? `Running on ${runningOn}` : "Running";

	return (
		<Row
			description={
				<>
					{SETTINGS["idle-mode"].description}
					{note ? <span className="mt-1 block">{note}</span> : null}
				</>
			}
			id="idle-mode"
			setting="idle-mode"
		>
			{doubt || play.idle === "running" ? (
				<>
					<Badge variant="secondary">
						<Dot tone={doubt ? "warn" : "ok"} />
						{doubt ?? where}
					</Badge>
					{play.canStop ? (
						<Button
							disabled={play.stopping}
							onClick={play.stop}
							variant="outline"
						>
							<SquareIcon className="fill-current" data-icon="inline-start" />
							{play.stopping ? "Stopping…" : "Stop"}
						</Button>
					) : null}
				</>
			) : (
				<>
					<OptionSelect
						className="w-72"
						disabled={busy || play.running || joinable.length === 0}
						id="idle-mode"
						onValueChange={idle.choose}
						options={idleOptions(joinable)}
						placeholder={idle.loading ? "Loading servers…" : "Pick a server"}
						value={idle.pick?.serverId ?? ""}
					/>
					<Button
						disabled={!idle.canStart}
						onClick={() => idle.start()}
						variant="outline"
					>
						<PlayIcon data-icon="inline-start" />
						{busy ? "Starting…" : "Start"}
					</Button>
				</>
			)}
		</Row>
	);
}
