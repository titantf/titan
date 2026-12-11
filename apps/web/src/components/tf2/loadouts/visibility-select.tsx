// Who can see a saved loadout: only its maker, anyone holding the link, or
// everyone (it is listed in Browse). The builder's Save and each card of My
// loadouts offer the same three.

import type { Visibility } from "@hype/contracts/tf2-creations/common";
import { VISIBILITIES } from "@hype/contracts/tf2-creations/common";
import { NativeSelect } from "@hype/ui/components/native-select";

const NAMES: Readonly<Record<Visibility, string>> = {
	private: "Only me",
	public: "Everyone, in Browse",
	unlisted: "Anyone with the link",
};

const isVisibility = (value: string): value is Visibility =>
	(VISIBILITIES as readonly string[]).includes(value);

export function VisibilitySelect({
	className,
	disabled,
	label,
	onPick,
	value,
}: {
	className?: string;
	disabled?: boolean;
	/** The accessible name: whose visibility this is. */
	label: string;
	onPick: (visibility: Visibility) => void;
	value: Visibility;
}) {
	return (
		<NativeSelect
			aria-label={label}
			className={className}
			disabled={disabled}
			onChange={(event) => {
				if (isVisibility(event.target.value)) {
					onPick(event.target.value);
				}
			}}
			value={value}
		>
			{VISIBILITIES.map((id) => (
				<option key={id} value={id}>
					{NAMES[id]}
				</option>
			))}
		</NativeSelect>
	);
}
