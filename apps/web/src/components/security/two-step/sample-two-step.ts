// Sample data for the two-step verification preview. All of it is made up:
// the setup key is not a real secret and the QR code is a fixed pattern that
// looks like a QR code and does NOT scan.
import { DEFAULT_PROTECTION } from "./protection";
import type {
	QrMatrix,
	RecoveryRequest,
	RememberedDevice,
	TwoStepPlayer,
	TwoStepSetup,
	TwoStepStatus,
} from "./types";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const QR_SIZE = 37;
const FINDER = 7;

/** A 7×7 finder pattern module: ring, gap, 3×3 core. */
const finderDark = (x: number, y: number): boolean => {
	const edge = x === 0 || y === 0 || x === FINDER - 1 || y === FINDER - 1;
	const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
	return edge || core;
};

const FAR = QR_SIZE - FINDER;
const ALIGN = QR_SIZE - 9;
const CORNERS = [
	[0, 0],
	[FAR, 0],
	[0, FAR],
] as const;

/** A finder pattern or the light ring around it at (x, y), else null. */
function finderAt(x: number, y: number): boolean | null {
	for (const [cx, cy] of CORNERS) {
		const dx = x - cx;
		const dy = y - cy;
		if (dx >= -1 && dx <= FINDER && dy >= -1 && dy <= FINDER) {
			const inside = dx >= 0 && dx < FINDER && dy >= 0 && dy < FINDER;
			return inside && finderDark(dx, dy);
		}
	}
	return null;
}

/** The fixed parts of the pattern at (x, y), or null where the noise goes. */
function fixedModule(x: number, y: number): boolean | null {
	const finder = finderAt(x, y);
	if (finder !== null) {
		return finder;
	}
	if (x === 6 || y === 6) {
		return (x + y) % 2 === 0;
	}
	const ring = Math.max(Math.abs(x - ALIGN), Math.abs(y - ALIGN));
	return ring <= 2 ? ring !== 1 : null;
}

/** A fixed, made-up matrix with the look of a QR code. It will not scan. */
function sampleQr(): QrMatrix {
	let seed = 20_261_130;
	const next = () => {
		seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
		return seed / 2_147_483_648;
	};
	const rows = Array.from({ length: QR_SIZE }, (_row, y) =>
		Array.from({ length: QR_SIZE }, (_module, x) => {
			const noise = next() < 0.47;
			return (fixedModule(x, y) ?? noise) ? "1" : "0";
		}).join("")
	);
	return { rows, size: QR_SIZE };
}

export const SAMPLE_PLAYER: TwoStepPlayer = {
	avatar: "/demo/avatars/02.svg",
	name: "Sample Soldier",
};

export const SAMPLE_SETUP: TwoStepSetup = {
	backupCodes: [
		"K7M2Q-9TXRD",
		"B4WNE-6HPZA",
		"T9CVU-3KJ7M",
		"R2XGA-8DQ5N",
		"H6PYS-4FWB9",
		"M3ZKE-7UTC2",
		"W8DNJ-5RGX4",
		"C5QHV-2MYA6",
		"P7FBT-9ESK3",
		"N4JRU-6XWH8",
	],
	qr: sampleQr(),
	totpURI:
		"otpauth://totp/titan.tf:Sample%20Soldier?secret=SAMPLEKEYSAMPLEKEYSAMPLEKEYSAMPLEKEYSAMPLEKEYSAMPLEK&issuer=titan.tf&digits=6&period=30",
};

/** A second set, for "Make new codes". */
export const SAMPLE_NEW_CODES: string[] = [
	"X3TGM-7BKQ2",
	"D9HWA-4NZV6",
	"J5RCE-8PUY3",
	"V2KSN-6MDF9",
	"Q8BXT-3GHJ4",
	"F6YPU-9WCA7",
	"Z4MDR-2TEK5",
	"G7NVH-5QSB8",
	"S3WJC-8XRP2",
	"A9EUK-4FTM6",
];

/** The code the preview accepts. Every other code is "wrong". */
export const SAMPLE_CODE = "246810";

const at = (now: number, offset: number) =>
	new Date(now + offset).toISOString();

function sampleDevices(now: number): RememberedDevice[] {
	return [
		{
			browser: "Chrome",
			country: "Singapore",
			current: true,
			expiresAt: at(now, 27 * DAY_MS),
			id: "device-1",
			lastUsedAt: at(now, -5 * 60_000),
			mobile: false,
			name: "Home PC",
			os: "Windows",
			rememberedAt: at(now, -3 * DAY_MS),
		},
		{
			browser: "Safari",
			country: "Singapore",
			current: false,
			expiresAt: at(now, 9 * DAY_MS),
			id: "device-2",
			lastUsedAt: at(now, -2 * DAY_MS),
			mobile: true,
			name: "",
			os: "iOS",
			rememberedAt: at(now, -21 * DAY_MS),
		},
		{
			browser: "Firefox",
			country: "Malaysia",
			current: false,
			expiresAt: at(now, 2 * DAY_MS),
			id: "device-3",
			lastUsedAt: at(now, -26 * DAY_MS),
			mobile: false,
			name: "Old laptop",
			os: "Linux",
			rememberedAt: at(now, -28 * DAY_MS),
		},
	];
}

export function sampleRecovery(now: number): RecoveryRequest {
	return {
		from: "Chrome on Windows · Germany",
		id: "recovery-1",
		removesAt: at(now, 6 * DAY_MS + 4 * HOUR_MS),
		requestedAt: at(now, -20 * HOUR_MS),
		ticketId: "T-4821",
	};
}

/** The status a player sees: off, or on for a few months. */
export function sampleStatus(
	now: number,
	{
		enabled,
		required = false,
		recovery = false,
	}: { enabled: boolean; recovery?: boolean; required?: boolean }
): TwoStepStatus {
	return {
		backupCodesLeft: enabled ? 8 : 0,
		backupCodesTotal: 10,
		devices: enabled ? sampleDevices(now) : [],
		enabled,
		enabledAt: enabled ? at(now, -96 * DAY_MS) : null,
		lastUsedAt: enabled ? at(now, -2 * DAY_MS) : null,
		protection: DEFAULT_PROTECTION,
		recovery: enabled && recovery ? sampleRecovery(now) : null,
		required,
	};
}

/** The sale behind the prompt in the preview (real item art, made-up price). */
export const SAMPLE_SALE = {
	image: "images/items/key.png",
	name: "Titan Key",
	price: 4250,
	quality: "Legendary",
	usualPrice: 4400,
} as const;

/** The states of the dev preview (`/two-step-preview?state=…`). */
export const PREVIEW_STATES = [
	{ id: "off", label: "Off" },
	{ id: "setup", label: "Setup" },
	{ id: "codes", label: "Backup codes" },
	{ id: "on", label: "On" },
	{ id: "sale", label: "Before a sale" },
	{ id: "sign-in", label: "Sign-in step" },
	{ id: "recovery", label: "Lost phone request" },
	{ id: "staff", label: "Staff, off" },
	{ id: "staff-banner", label: "Staff banner" },
	{ id: "staff-blocked", label: "Staff console" },
] as const;

export type PreviewState = (typeof PREVIEW_STATES)[number]["id"];
