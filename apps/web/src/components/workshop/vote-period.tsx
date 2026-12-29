import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { toViewerInput } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";

import { FormSection } from "./shared";
import { SwitchRow } from "./vote-switch-row";

/** Until when players can vote. */
export function VotingPeriod({
	editing,
	endsAt,
	hydrated,
	noEnd,
	onChange,
	zone,
}: {
	editing: boolean;
	endsAt: string;
	hydrated: boolean;
	noEnd: boolean;
	onChange: (part: { endsAt?: string; noEnd?: boolean }) => void;
	zone: string;
}) {
	return (
		<FormSection step={4} title="Voting Period">
			<SwitchRow
				checked={noEnd}
				description="Keep the vote open until it is closed manually."
				id="vote-noend"
				label="No End"
				onChange={(on) => onChange({ noEnd: on })}
			/>
			{noEnd ? null : (
				<div className="flex flex-wrap items-end gap-2">
					<div className="grid gap-2">
						<Label htmlFor="vote-ends">
							{hydrated ? `Ends On (${zonePlace(zone)})` : "Ends On"}
						</Label>
						<Input
							disabled={!hydrated}
							id="vote-ends"
							onChange={(e) => onChange({ endsAt: e.target.value })}
							required
							type="datetime-local"
							value={hydrated ? endsAt : ""}
						/>
					</div>
					{editing ? (
						<Button
							disabled={!hydrated}
							onClick={() =>
								onChange({ endsAt: toViewerInput(Date.now(), zone) })
							}
							type="button"
							variant="outline"
						>
							Now
						</Button>
					) : null}
				</div>
			)}
		</FormSection>
	);
}
