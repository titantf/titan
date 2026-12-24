"""Scratch, not for main (titantf/titan#1856): haze, embers, glow and the dark edge over the drawn scene."""
import sys, os; sys.path.insert(0, "../py")
import numpy as np, OpenEXR
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom
src, out = sys.argv[1:3]; f = OpenEXR.File(src); ch = f.parts[0].channels if hasattr(f, "parts") else f.channels(); print("channels", list(ch))
mist = next(np.asarray(c.pixels) for n, c in ch.items() if "mist" in n.lower()); mist = mist if mist.ndim == 2 else mist[..., 0]
com = [n for n in ch if "combined" in n.lower() or n in ("RGB", "RGBA", "R")]; print("combined", com); lin = np.asarray(ch[com[0]].pixels).astype(np.float32)
if lin.ndim == 2: q = com[0][:-1]; lin = np.dstack([np.asarray(ch[q+k].pixels) for k in "RGB"]).astype(np.float32)
lin = lin[..., :3]; H, W = lin.shape[:2]; k = W/1280; lum = lin.mean(2); print("light", np.percentile(lum, (5, 25, 50, 75, 95, 99)).round(4), "mist", np.percentile(mist, (5, 50, 95)).round(2))
lin = lin*float(os.environ.get("EXPOSE") or .62)
rng = np.random.default_rng(11)
def cloud(cell, seed):
    r = np.random.default_rng(seed); a = np.zeros((H, W), np.float32); amp = 1.; tot = 0
    for o in range(5):
        c = max(2, cell/2**o*k); g = r.random((int(H/c)+4, int(W/c)+4)); z = zoom(g, (H/(g.shape[0]-3)+.5, W/(g.shape[1]-3)+.5), order=3)[:H, :W]; z = np.pad(z, ((0, H-z.shape[0]), (0, W-z.shape[1])), "edge"); a += amp*z; tot += amp; amp *= .55
    return a/tot
y, x = np.mgrid[0:H, 0:W]; u, v = x/W, y/H
# haze: warm low and far, sooty high
n = cloud(420, 3); n2 = cloud(230, 8); d = np.where(mist > .995, .35, np.clip(mist, 0, 1)**1.3); heat = np.exp(-(((u-.5)/.42)**2+((v-.52)/.33)**2))
haze = np.array([.95, .23, .035])*(.05+.42*heat[..., None])*(.55+.9*n[..., None]); a = np.clip(d*(.12+.30*n), 0, .30)[..., None]; c = lin*(1-a)+haze*a
smoke = np.clip((n2-.47)*3.2, 0, 1)*np.clip((.55-v)/.5, 0, 1)*np.clip(d*1.5, 0, 1); c = c*(1-.6*smoke[..., None])+np.array([.035, .012, .009])*.6*smoke[..., None]
# embers: short bright streaks that rise from the fire
e = np.zeros((H, W, 3), np.float32)
for i in range(190):
    big = rng.random()**5; px, py = rng.normal(.5, .3)*W, rng.uniform(.02, .98)*H; r = (.55+2.6*big)*k; ln = r*rng.uniform(1.2, 4); t = rng.normal(-1.2, .5); q = 14*k+ln+r*3
    x0, x1, y0, y1 = int(max(px-q, 0)), int(min(px+q, W)), int(max(py-q, 0)), int(min(py+q, H))
    if x1 <= x0 or y1 <= y0: continue
    X, Y = x[y0:y1, x0:x1]-px, y[y0:y1, x0:x1]-py; al = X*np.cos(t)+Y*np.sin(t); ac = -X*np.sin(t)+Y*np.cos(t); s = np.exp(-(np.maximum(np.abs(al)-ln, 0)**2+ac**2)/(r*r)); e[y0:y1, x0:x1] += (s*rng.uniform(.35, 1.6))[..., None]*np.array([1, .42, .09])
c += e
g = np.maximum(c-.9, 0); c += .22*np.dstack([gaussian_filter(g[..., i], 12*k) for i in range(3)])+.18*np.dstack([gaussian_filter(g[..., i], 48*k) for i in range(3)])
vig = 1-.72*np.clip(((u-.5)/.62)**2+((v-.5)/.66)**2-.22, 0, 1); c *= vig[..., None]*np.clip(1-.55*np.clip((v-.86)/.14, 0, 1), 0, 1)[..., None]
c = np.maximum(c-.002, 0)*float(os.environ.get("GAIN") or .55); s = ((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14)).clip(0, 1); s = np.where(s <= .0031308, s*12.92, 1.055*s**(1/2.4)-.055)+rng.normal(0, .006, (H, W, 1))
p = Image.fromarray((s.clip(0, 1)*255+.5).astype("u1")); p = p if p.size == (1280, 720) or W < 1280 else p.resize((1280, 720), Image.LANCZOS)
for q in (88, 84, 80, 74, 68):
    p.save(out + "/cover.webp", quality=q, method=6)
    if os.path.getsize(out + "/cover.webp") < 190_000: break
p.save(out + "/cover.jpg", quality=92); print("cover", p.size, "quality", q, os.path.getsize(out + "/cover.webp"))
