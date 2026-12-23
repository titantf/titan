// Team colours and class emblems for the Legend Eggs (titan#1075),
// painted by legend-egg-scene.js. Kept apart so each file stays short.

export const TEAMS = {
	blu: {
		band: "#efe2c2",
		crack: "#a8e4ff",
		deep: "#223a4e",
		glow: [110, 175, 255],
		mid: "#4a7592",
		speck: ["110, 150, 180", "20, 34, 48"],
		top: "#6a95b2",
	},
	red: {
		band: "#f2c25a",
		crack: "#ffd27a",
		deep: "#561617",
		glow: [255, 140, 90],
		mid: "#9c3134",
		speck: ["200, 80, 80", "50, 10, 12"],
		top: "#b8443f",
	},
};

export const GOLD = "#f2c25a";

/** A path from [x, y] points. */
function poly(points) {
	const p = new Path2D();
	for (const [i, [x, y]] of points.entries()) {
		if (i) {
			p.lineTo(x, y);
		} else {
			p.moveTo(x, y);
		}
	}
	p.closePath();
	return p;
}

/**
 * The class emblems, drawn in surface units round (0, 0) on the front, about
 * 0.8 units across. `c` is the context, `hm` true when drawing the height map
 * (fill everything raised).
 */
export const EMBLEMS = {
	engineer(c, hm) {
		c.rotate(-0.75);
		c.scale(1.15, 1.15);
		c.fillStyle = hm ? "#b0b0b0" : "#cfd3d8";
		c.strokeStyle = hm ? "#b0b0b0" : "#3a3f45";
		c.lineWidth = 0.025;
		// Handle with a grip, and an open jaw at each end.
		const handle = new Path2D();
		handle.roundRect(-0.06, -0.34, 0.12, 0.62, 0.05);
		c.fill(handle);
		c.stroke(handle);
		for (const [y, open] of [
			[0.32, 1],
			[-0.38, -1],
		]) {
			const head = new Path2D();
			head.arc(0, y, 0.15, 0, Math.PI * 2);
			c.fill(head);
			c.stroke(head);
			c.fillStyle = hm ? "#808080" : TEAMS.red.mid;
			c.fill(
				poly([
					[-0.06, y + open * 0.02],
					[0.06, y + open * 0.02],
					[0.08, y + open * 0.2],
					[-0.08, y + open * 0.2],
				])
			);
			c.fillStyle = hm ? "#b0b0b0" : "#cfd3d8";
		}
		if (!hm) {
			c.fillStyle = "#8e959c";
			c.fillRect(-0.06, -0.16, 0.12, 0.26);
		}
	},
	heavy(c, hm) {
		c.rotate(-0.5);
		c.fillStyle = hm ? "#a0a0a0" : "#4a3220";
		c.fillRect(-0.95, -0.08, 1.9, 0.16);
		for (let x = -0.88; x <= 0.9; x += 0.13) {
			c.fillStyle = hm ? "#c0c0c0" : "#d9a441";
			c.fillRect(x - 0.04, -0.02, 0.08, 0.2);
			c.fillStyle = hm ? "#d0d0d0" : "#c06a2a";
			c.beginPath();
			c.moveTo(x - 0.04, 0.18);
			c.quadraticCurveTo(x - 0.04, 0.3, x, 0.32);
			c.quadraticCurveTo(x + 0.04, 0.3, x + 0.04, 0.18);
			c.fill();
		}
		if (!hm) {
			c.fillStyle = "rgba(0, 0, 0, 0.35)";
			c.fillRect(-0.95, -0.08, 1.9, 0.03);
		}
	},
	medic(c, hm) {
		c.fillStyle = hm ? "#b0b0b0" : "#f3e9d2";
		c.beginPath();
		c.arc(0, 0, 0.33, 0, Math.PI * 2);
		c.fill();
		if (!hm) {
			c.strokeStyle = GOLD;
			c.lineWidth = 0.03;
			c.beginPath();
			c.arc(0, 0, 0.29, 0, Math.PI * 2);
			c.stroke();
		}
		c.fillStyle = hm ? "#c8c8c8" : "#b8383b";
		c.fillRect(-0.075, -0.22, 0.15, 0.44);
		c.fillRect(-0.22, -0.075, 0.44, 0.15);
	},
	pyro(c, hm) {
		const flame = (s, color) => {
			c.save();
			c.scale(s, s);
			c.fillStyle = hm ? "#b8b8b8" : color;
			c.beginPath();
			c.moveTo(0, -0.34);
			c.bezierCurveTo(0.3, -0.34, 0.34, -0.04, 0.2, 0.12);
			c.bezierCurveTo(0.22, 0.02, 0.14, -0.04, 0.1, -0.02);
			c.bezierCurveTo(0.2, 0.16, 0.08, 0.3, 0.02, 0.42);
			c.bezierCurveTo(0.0, 0.26, -0.1, 0.18, -0.14, 0.12);
			c.bezierCurveTo(-0.14, 0.2, -0.18, 0.24, -0.24, 0.28);
			c.bezierCurveTo(-0.36, 0.06, -0.3, -0.34, 0, -0.34);
			c.fill();
			c.restore();
		};
		flame(1.05, "#ff7a1a");
		if (!hm) {
			c.translate(0, -0.06);
			flame(0.68, "#ffc23a");
			c.translate(0, -0.04);
			flame(0.36, "#fff1b0");
		}
	},
	sniper(c, hm) {
		const ink = hm ? "#b8b8b8" : "#f0e2c2";
		c.strokeStyle = ink;
		c.lineWidth = 0.05;
		c.beginPath();
		c.arc(0, 0, 0.3, 0, Math.PI * 2);
		c.stroke();
		c.lineWidth = 0.03;
		c.beginPath();
		c.arc(0, 0, 0.17, 0, Math.PI * 2);
		c.stroke();
		c.fillStyle = ink;
		for (let i = 0; i < 4; i += 1) {
			c.save();
			c.rotate((i * Math.PI) / 2);
			c.fillRect(-0.02, 0.07, 0.04, 0.34);
			c.restore();
		}
		c.fillStyle = hm ? "#c8c8c8" : "#d0302a";
		c.beginPath();
		c.arc(0, 0, 0.04, 0, Math.PI * 2);
		c.fill();
	},
	soldier(c, hm) {
		c.rotate(-0.55);
		const body = hm ? "#b0b0b0" : "#e9dcc2";
		c.fillStyle = hm ? "#a0a0a0" : "#3e444b";
		// Fins.
		c.fill(
			poly([
				[-0.08, -0.22],
				[-0.2, -0.38],
				[-0.08, -0.32],
			])
		);
		c.fill(
			poly([
				[0.08, -0.22],
				[0.2, -0.38],
				[0.08, -0.32],
			])
		);
		c.fillStyle = body;
		c.fillRect(-0.09, -0.34, 0.18, 0.5);
		c.fillStyle = hm ? "#c0c0c0" : "#8e959c";
		c.beginPath();
		c.moveTo(-0.09, 0.16);
		c.quadraticCurveTo(-0.08, 0.34, 0, 0.42);
		c.quadraticCurveTo(0.08, 0.34, 0.09, 0.16);
		c.fill();
		if (!hm) {
			c.fillStyle = TEAMS.red.mid;
			c.fillRect(-0.09, -0.06, 0.18, 0.06);
			c.fillRect(-0.09, 0.06, 0.18, 0.03);
			// Exhaust.
			c.fillStyle = "#ffb03a";
			c.beginPath();
			c.moveTo(-0.07, -0.34);
			c.quadraticCurveTo(0, -0.56, 0.07, -0.34);
			c.fill();
		}
	},
	spy(c, hm) {
		c.fillStyle = hm ? "#b0b0b0" : "#1e2a44";
		c.beginPath();
		c.ellipse(0, 0.02, 0.25, 0.33, 0, 0, Math.PI * 2);
		c.fill();
		c.fillStyle = hm ? "#707070" : "#d99a72";
		for (const s of [-1, 1]) {
			c.beginPath();
			c.ellipse(s * 0.1, 0.08, 0.075, 0.045, s * -0.25, 0, Math.PI * 2);
			c.fill();
		}
		c.beginPath();
		c.ellipse(0, -0.14, 0.08, 0.035, 0, 0, Math.PI * 2);
		c.fill();
		if (!hm) {
			// Brows and pupils.
			c.strokeStyle = "#1e2a44";
			c.lineWidth = 0.025;
			for (const s of [-1, 1]) {
				c.beginPath();
				c.moveTo(s * 0.04, 0.13);
				c.lineTo(s * 0.17, 0.11);
				c.stroke();
				c.fillStyle = "#2a1a10";
				c.beginPath();
				c.arc(s * 0.09, 0.075, 0.018, 0, Math.PI * 2);
				c.fill();
			}
		}
	},
};
