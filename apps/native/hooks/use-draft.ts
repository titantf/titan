import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";

import { useUserId } from "@/hooks/use-me";
import {
	type DraftFields,
	draftKey,
	dropSent,
	holdsSent,
	keepDraft,
	loadDraft,
	type SentTexts,
	saveDraft,
} from "@/lib/drafts";
import { debounce } from "@/lib/serial";

const SAVE_DELAY_MS = 500;

/**
 * The fields of a form, saved on the phone while the player types and back
 * when the form opens again. `empty` is a constant outside the component.
 *
 * Call `sending` when the form is sent: the app itself keeps what it sends,
 * also when it closes meanwhile, so a saved copy would be posted twice. Call
 * `failed` when it was refused, and `clear` when it is posted.
 *
 * All three can come late: after an edit ("Try again" sends the old text), or
 * when this screen is gone and the same box is open again. What the player
 * wrote since then stays.
 */
export function useDraft<T extends DraftFields>(
	box: string,
	empty: T,
	onRestored?: (draft: T) => void
) {
	const userId = useUserId();
	const key = userId ? draftKey(userId, box) : null;
	const [draft, setDraft] = useState(empty);
	const latest = useRef(empty);
	const touched = useRef(false);
	const mounted = useRef(false);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const [saveSoon] = useState(() =>
		debounce((at: string, value: DraftFields) => {
			saveDraft(AsyncStorage, at, value);
		}, SAVE_DELAY_MS)
	);
	const restored = useRef(onRestored);
	useEffect(() => {
		restored.current = onRestored;
	});

	useEffect(() => {
		if (!key) {
			return;
		}
		let active = true;
		loadDraft(AsyncStorage, key, empty).then((saved) => {
			// Typed before the saved text was read: what is on screen counts.
			if (active && saved && !touched.current) {
				latest.current = saved;
				setDraft(saved);
				restored.current?.(saved);
			}
		});
		return () => {
			active = false;
			saveSoon.flush();
		};
	}, [empty, key, saveSoon]);

	const put = (value: T) => {
		touched.current = true;
		latest.current = value;
		setDraft(value);
	};
	return {
		/** Its saved copy is gone since `sending`. */
		clear: (sent: SentTexts) => {
			if (holdsSent(latest.current, sent)) {
				saveSoon.cancel();
				put(empty);
			}
		},
		draft,
		failed: () => {
			if (key) {
				keepDraft(AsyncStorage, key, latest.current);
			}
		},
		sending: (sent: SentTexts) => {
			if (!key) {
				return;
			}
			if (!mounted.current) {
				dropSent(AsyncStorage, key, sent);
			} else if (holdsSent(latest.current, sent)) {
				saveSoon.cancel();
				saveDraft(AsyncStorage, key, empty);
			}
		},
		update: (patch: Partial<T>) => {
			put({ ...latest.current, ...patch });
			if (key) {
				saveSoon(key, latest.current);
			}
		},
	};
}
