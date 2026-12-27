/** What `navigator` says about the device. */
export interface Device {
	maxTouchPoints: number;
	userAgent: string;
}

const APPLE_MOBILE = /iPhone|iPad|iPod/u;
const OTHER_MOBILE = /Android|Mobile/u;

/** An iPad asks for desktop pages as a Mac; only it has a touch screen. */
export const isAppleMobile = ({ maxTouchPoints, userAgent }: Device): boolean =>
	APPLE_MOBILE.test(userAgent) ||
	(userAgent.includes("Macintosh") && maxTouchPoints > 1);

/** A phone or a tablet: Team Fortress 2 does not run there. */
export const isPhone = (device: Device): boolean =>
	isAppleMobile(device) || OTHER_MOBILE.test(device.userAgent);
