// The "New" marks of the launcher's settings (#2999): on a setting's row, on
// its section and on the way there. What is new to whom is in
// lib/use-new-settings.ts, the looks are the website's own.
import {
	NewDot,
	NewInside,
	NewMark,
} from "@hype/site/components/site/new-mark";
import { whenRead } from "@hype/site/lib/new-badges/when-read";
import { useEffect, useRef, useState } from "react";

import type { Way } from "../lib/setting-dates";
import {
	markSeenSoon,
	useNewSettings,
	useNewSettingsSync,
} from "../lib/use-new-settings";

/** Works out what is new, for every mark. Once, at the app root. */
export function NewSettingsSync() {
	useNewSettingsSync();
	return null;
}

function SettingMark({
	className,
	id,
	still,
}: {
	className?: string;
	id: string;
	still: boolean;
}) {
	const fresh = useNewSettings().has(id);
	const [read, setRead] = useState(false);
	const ref = useRef<HTMLSpanElement>(null);
	const waits = fresh && !(read || still);
	useEffect(() => {
		const el = ref.current;
		if (!(waits && el)) {
			return;
		}
		return whenRead(el, () => {
			setRead(true);
			markSeenSoon(id);
		});
	}, [id, waits]);
	return fresh || read ? (
		<NewMark className={className} id={id} ref={ref} />
	) : null;
}

/**
 * On a setting's own row: seen once it was on the screen for a second, and
 * gone the next time the page opens. `still` is for a list that only names
 * the setting (the settings search). Nothing without an id: no date, not new.
 */
export function NewSetting({
	className,
	id,
	still = false,
}: {
	className?: string;
	id: string | undefined;
	still?: boolean;
}) {
	return id ? (
		<SettingMark className={className} id={id} still={still} />
	) : null;
}

/** On the section of new settings: it stays as long as their own marks do. */
export function NewIn({ ids }: { ids: readonly string[] }) {
	const all = useNewSettings();
	const fresh = ids.some((id) => all.has(id));
	const [shown, setShown] = useState(false);
	if (fresh && !shown) {
		setShown(true);
	}
	return fresh || shown ? <NewMark /> : null;
}

/** On a menu row that leads to new settings. */
export function WayMark({
	className,
	way,
}: {
	className?: string;
	way: Way | null;
}) {
	if (way === null) {
		return null;
	}
	return way === "itself" ? (
		<NewMark className={className} />
	) : (
		<NewInside className={className} />
	);
}

/** After the name of a sidebar row; the rail of icons only says it. */
export function RowNew({ rail, way }: { rail: boolean; way: Way | null }) {
	if (rail && way !== null) {
		return (
			<span className="sr-only">
				{way === "itself" ? ", New" : ", New inside"}
			</span>
		);
	}
	return <WayMark className="ml-2" way={way} />;
}

/** On the corner of an icon or a picture, whose name says it in words. */
export const CornerDot = ({ className }: { className: string }) => (
	<NewDot className={`absolute ${className}`} />
);
