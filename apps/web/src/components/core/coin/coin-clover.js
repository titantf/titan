// The lucky coin's mark, a four-leaf clover, drawn in white into a 2D
// canvas. coin-scene.js turns it into the emboss and enamel maps.

/**
 * One clover leaf: a heart with its tip at the origin, lobes towards -y,
 * `w` wide and `l` long.
 */
function leafPath(w, l) {
	const x = (n) => (n * w) / 1.1;
	const y = (n) => n * l;
	const p = new Path2D();
	p.moveTo(0, 0);
	p.bezierCurveTo(x(-0.15), y(-0.15), x(-0.55), y(-0.4), x(-0.55), y(-0.7));
	p.bezierCurveTo(x(-0.55), y(-0.95), x(-0.3), y(-1.05), x(-0.15), y(-0.98));
	p.bezierCurveTo(x(-0.07), y(-0.94), x(-0.02), y(-0.88), 0, y(-0.8));
	p.bezierCurveTo(x(0.02), y(-0.88), x(0.07), y(-0.94), x(0.15), y(-0.98));
	p.bezierCurveTo(x(0.3), y(-1.05), x(0.55), y(-0.95), x(0.55), y(-0.7));
	p.bezierCurveTo(x(0.55), y(-0.4), x(0.15), y(-0.15), 0, 0);
	p.closePath();
	return p;
}

/**
 * The lucky coin's mark: a four-leaf clover with a curled stem, in white,
 * centred in a `size` square and `fill` of it wide. `grow` widens it (in
 * 1000-unit box units) for the emboss shoulders.
 */
export function drawClover(ctx, size, fill = 0.7, grow = 0) {
	ctx.save();
	const k = (size * fill) / 1000;
	ctx.translate(size / 2, size / 2 - 20 * k);
	ctx.scale(k, k);
	ctx.fillStyle = "#fff";
	ctx.strokeStyle = "#fff";
	ctx.lineCap = "round";
	ctx.lineJoin = "round";
	// Stem first, under the leaves: down from the heart, curling left.
	ctx.lineWidth = 46 + grow;
	ctx.beginPath();
	ctx.moveTo(0, 40);
	ctx.bezierCurveTo(30, 200, 10, 330, -110, 430);
	ctx.stroke();
	const leaf = leafPath(400, 370);
	ctx.lineWidth = 6 + grow;
	for (const turn of [45, 135, 225, 315]) {
		ctx.save();
		ctx.rotate((turn * Math.PI) / 180);
		ctx.translate(0, -14);
		ctx.fill(leaf);
		ctx.stroke(leaf);
		ctx.restore();
	}
	ctx.restore();
}
