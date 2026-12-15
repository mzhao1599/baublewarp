"""baublewarp kill-test model. Units: mm. Table is z=0. Viewer sits toward -y.
Print maker (inverse, per-pixel 1-D root find) and viewer (forward ray trace) are independent."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

RING_A = 12.0   # paper collar radius (mm)
RING_H = 6.0    # paper collar height (mm)
A4 = (210.0, 297.0)

def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)

def center_height(r, lift=RING_H, a=RING_A):
    return lift + np.sqrt(r * r - a * a)

def eye_pos(C, D, e_deg, az_deg=0.0):
    e, az = np.radians(e_deg), np.radians(az_deg)
    # azimuth rotates viewer about the vertical through the ball
    return C + D * np.array([np.sin(az) * np.cos(e), -np.cos(az) * np.cos(e), np.sin(e)])

def camera(E, C):
    fwd = unit(C - E)
    right = unit(np.cross(fwd, [0, 0, 1.0]))
    up = np.cross(right, fwd)
    return fwd, right, up

# ---------------- target images in view coords (u,v) mm on plane through ball centre ----------
FONT = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"

class Target:
    """binary/gray image defined on window box [u0,u1]x[v0,v1] (mm in view plane)."""
    def __init__(self, img, box):
        self.img = np.asarray(img, dtype=np.float32) / 255.0  # 1 = white, 0 = ink
        self.box = box
    def sample(self, u, v):
        u0, u1, v0, v1 = self.box
        h, w = self.img.shape
        x = (u - u0) / (u1 - u0) * (w - 1)
        y = (v1 - v) / (v1 - v0) * (h - 1)
        inside = (x >= 0) & (x <= w - 1) & (y >= 0) & (y <= h - 1)
        xi = np.clip(x, 0, w - 1.001); yi = np.clip(y, 0, h - 1.001)
        x0 = xi.astype(int); y0 = yi.astype(int); fx = xi - x0; fy = yi - y0
        im = self.img
        val = (im[y0, x0] * (1 - fx) * (1 - fy) + im[y0, x0 + 1] * fx * (1 - fy)
               + im[y0 + 1, x0] * (1 - fx) * fy + im[y0 + 1, x0 + 1] * fx * fy)
        return np.where(inside, val, 1.0), inside

def text_image(s, w_px=600, h_px=150):
    img = Image.new("L", (w_px, h_px), 255)
    d = ImageDraw.Draw(img)
    size = h_px
    while True:
        f = ImageFont.truetype(FONT, size)
        bb = d.textbbox((0, 0), s, font=f)
        if bb[2] - bb[0] <= w_px * 0.96 and bb[3] - bb[1] <= h_px * 0.86:
            break
        size -= 2
    x = (w_px - (bb[2] - bb[0])) / 2 - bb[0]
    y = (h_px - (bb[3] - bb[1])) / 2 - bb[1]
    d.text((x, y), s, font=f, fill=0)
    return img, (f, x, y)

def icon_image(kind, w_px=300, h_px=300):
    img = Image.new("L", (w_px, h_px), 255)
    d = ImageDraw.Draw(img)
    W, H = w_px, h_px
    if kind == "tree":
        d.polygon([(W*.5, H*.05), (W*.2, H*.4), (W*.35, H*.4), (W*.12, H*.72), (W*.88, H*.72), (W*.65, H*.4), (W*.8, H*.4)], fill=0)
        d.rectangle([W*.43, H*.72, W*.57, H*.92], fill=0)
    elif kind == "star":
        pts = []
        for k in range(10):
            ang = np.pi / 2 + k * np.pi / 5
            rr = (0.46 if k % 2 == 0 else 0.19) * W
            pts.append((W / 2 + rr * np.cos(ang), H * .53 - rr * np.sin(ang)))
        d.polygon(pts, fill=0)
    elif kind == "heart":
        t = np.linspace(0, 2 * np.pi, 400)
        x = 16 * np.sin(t) ** 3; y = 13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t)
        d.polygon(list(zip(W / 2 + x * W / 36, H * .45 - y * H / 36)), fill=0)
    return img

# ---------------- print maker (inverse map) ----------------
def make_print(target, r, e_deg, D, px_mm=0.5, sheet=A4, ball_xy=(0.0, 0.0), sheet_off=None, iters=36):
    """Return print raster (1=white,0=ink), its world bounds, and mask of used pixels.
    Sheet is placed with the ball near its far (+y) edge; sheet_off = (x_min, y_min) world coords."""
    C = np.array([ball_xy[0], ball_xy[1], center_height(r)])
    E = eye_pos(C, D, e_deg)
    fwd, right, up = camera(E, C)
    W, H = sheet
    if sheet_off is None:
        sheet_off = (-W / 2, -H + 60.0)
    xs = sheet_off[0] + (np.arange(int(W / px_mm)) + 0.5) * px_mm
    ys = sheet_off[1] + (np.arange(int(H / px_mm)) + 0.5) * px_mm
    X, Y = np.meshgrid(xs, ys)
    Q = np.stack([X, Y, np.zeros_like(X)], -1).reshape(-1, 3)
    a = unit(E - C)
    QC = Q - C
    qa = QC @ a
    bvec = QC - qa[:, None] * a
    bn = np.linalg.norm(bvec, axis=1)
    b = bvec / np.maximum(bn, 1e-9)[:, None]
    phiQ = np.arctan2(bn, qa)
    lo = np.zeros_like(phiQ); hi = phiQ.copy()
    Ed = np.array([np.linalg.norm(E - C), 0.0])
    Qd = np.stack([qa, bn], 1)
    for _ in range(iters):
        t = 0.5 * (lo + hi)
        n = np.stack([np.cos(t), np.sin(t)], 1)
        P = r * n
        wE = unit(Ed - P); wQ = unit(Qd - P)
        s = wE + wQ
        f = n[:, 0] * s[:, 1] - n[:, 1] * s[:, 0]
        pos = f > 0
        lo = np.where(pos, t, lo); hi = np.where(pos, hi, t)
    t = 0.5 * (lo + hi)
    P3 = C + r * (np.cos(t)[:, None] * a + np.sin(t)[:, None] * b)
    visible = np.cos(t) > r / np.linalg.norm(E - C)
    n2 = np.stack([np.cos(t), np.sin(t)], 1)
    visible &= ((Qd - r * n2) * n2).sum(1) > 0      # P must actually face Q
    visible &= ((Ed - r * n2) * n2).sum(1) > 0      # and face the eye
    # Q must be outside the collar and reflected ray must not be below the table first (fine)
    outside_ring = np.hypot(Q[:, 0] - C[0], Q[:, 1] - C[1]) > RING_A
    # reflected segment P->Q must not pass through the collar (|xy|<RING_A while z<=RING_H)
    s_h = np.clip((P3[:, 2] - RING_H) / P3[:, 2], 0, 1)
    Hp = P3[:, :2] - C[:2]; Hd = Q[:, :2] - P3[:, :2]
    s_star = np.clip(-(Hp * Hd).sum(1) / np.maximum((Hd * Hd).sum(1), 1e-9), s_h, 1.0)
    mind = np.linalg.norm(Hp + s_star[:, None] * Hd, axis=1)
    outside_ring &= mind > RING_A
    dP = P3 - E
    s_ = ((C - E) @ fwd) / (dP @ fwd)
    Xp = E + s_[:, None] * dP - C
    u = Xp @ right; v = Xp @ up
    val, inside = target.sample(u, v)
    ok = visible & outside_ring
    val = np.where(ok, val, 1.0)
    used = (ok & inside).reshape(X.shape)
    return dict(img=val.reshape(X.shape), xs=xs, ys=ys, px=px_mm, used=used, C=C,
                off=sheet_off, sheet=sheet)

def sample_print(pr, Qx, Qy):
    xs, ys, px = pr["xs"], pr["ys"], pr["px"]
    ix = (Qx - xs[0]) / px; iy = (Qy - ys[0]) / px
    h, w = pr["img"].shape
    inside = (ix >= 0) & (ix <= w - 1) & (iy >= 0) & (iy <= h - 1)
    ix = np.clip(ix, 0, w - 1.001); iy = np.clip(iy, 0, h - 1.001)
    x0 = ix.astype(int); y0 = iy.astype(int); fx = ix - x0; fy = iy - y0
    im = pr["img"]
    val = (im[y0, x0] * (1 - fx) * (1 - fy) + im[y0, x0 + 1] * fx * (1 - fy)
           + im[y0 + 1, x0] * (1 - fx) * fy + im[y0 + 1, x0 + 1] * fx * fy)
    return val, inside

# ---------------- viewer (forward trace) ----------------
SKY, TABLE, CAP, COLLAR = 0.62, 0.80, 0.45, 0.92

def render_view(pr, r_true, e_deg, D, az_deg=0.0, place=(0.0, 0.0), oblate=1.0,
                cap_tilt_deg=0.0, cap_frac=0.22, cap_len=0.30, half=None, n=220):
    """What the eye sees. Camera aims at the true ball centre. Returns gray image and grid."""
    C = np.array([pr["C"][0] + place[0], pr["C"][1] + place[1], center_height(r_true)])
    E = eye_pos(C, D, e_deg, az_deg)
    fwd, right, up = camera(E, C)
    half = half or 1.12 * r_true
    g = np.linspace(-half, half, n)
    U, V = np.meshgrid(g, g[::-1])
    pts = C + U[..., None] * right + V[..., None] * up
    d = unit(pts - E).reshape(-1, 3)
    radii = np.array([r_true, r_true, r_true * oblate])
    o = (E - C) / radii
    dd = d / radii
    A = (dd * dd).sum(1); B = 2 * (dd @ o); Cc = o @ o - 1
    disc = B * B - 4 * A * Cc
    hit = disc > 0
    tS = (-B - np.sqrt(np.maximum(disc, 0))) / (2 * A)
    P = E + tS[:, None] * d
    nrm = unit((P - C) / radii ** 2)
    rd = d - 2 * (d * nrm).sum(1, keepdims=True) * nrm
    out = np.full(len(d), SKY)
    # table hit
    down = rd[:, 2] < -1e-6
    tT = np.where(down, -P[:, 2] / np.where(down, rd[:, 2], -1), np.inf)
    Q = P + tT[:, None] * rd
    # collar wall occlusion: cylinder radius RING_A around ball axis, z in [0,RING_H]
    ox, oy = P[:, 0] - C[0], P[:, 1] - C[1]
    qa_ = rd[:, 0] ** 2 + rd[:, 1] ** 2
    qb = 2 * (ox * rd[:, 0] + oy * rd[:, 1]); qc = ox ** 2 + oy ** 2 - RING_A ** 2
    qd = qb * qb - 4 * qa_ * qc
    tw = (-qb + np.sqrt(np.maximum(qd, 0))) / (2 * np.maximum(qa_, 1e-12))  # entering from inside? ball is above ring; take nearest positive
    tw1 = (-qb - np.sqrt(np.maximum(qd, 0))) / (2 * np.maximum(qa_, 1e-12))
    tw = np.where(tw1 > 1e-6, tw1, tw)
    zw = P[:, 2] + tw * rd[:, 2]
    wall = (qd > 0) & (tw > 0) & (zw >= 0) & (zw <= RING_H) & (tw < tT)
    pv, pin = sample_print(pr, Q[:, 0], Q[:, 1])
    tab = np.where(pin, pv, TABLE)
    out = np.where(down, tab, out)
    out = np.where(down & wall, COLLAR, out)
    # cap: cylinder of radius cap_frac*r along axis tilted toward viewer by cap_tilt (in viewer azimuth frame)
    tilt = np.radians(cap_tilt_deg)
    toward = unit(np.array([E[0] - C[0], E[1] - C[1], 0.0]))
    axis = np.cos(tilt) * np.array([0, 0, 1.0]) + np.sin(tilt) * toward
    rc = cap_frac * r_true
    # points on ball under the cap
    rel = P - C
    along = rel @ axis
    perp = np.linalg.norm(rel - along[:, None] * axis, axis=1)
    under_cap = (along > 0) & (perp < rc)
    # rays hitting the protruding cap cylinder before the ball
    zc0 = np.sqrt(r_true ** 2 - rc ** 2)
    oe = E - C
    o_al = oe @ axis; d_al = d @ axis
    op = oe - o_al * axis; dp = d - d_al[:, None] * axis
    ca = (dp * dp).sum(1); cb = 2 * (dp @ op); cc = op @ op - rc * rc
    cd = cb * cb - 4 * ca * cc
    tc = (-cb - np.sqrt(np.maximum(cd, 0))) / (2 * np.maximum(ca, 1e-12))
    alc = o_al + tc * d_al
    cap_hit = (cd > 0) & (alc > zc0 - 0.05 * r_true) & (alc < r_true * (1 + cap_len)) & (tc > 0) & ((tc < tS) | ~hit)
    # also cap top disc (seen from above)
    tt = (r_true * (1 + cap_len) - o_al) / np.where(np.abs(d_al) > 1e-9, d_al, 1e-9)
    pt = oe + tt[:, None] * d
    ptp = pt - (pt @ axis)[:, None] * axis
    top_hit = (tt > 0) & (np.linalg.norm(ptp, axis=1) < rc) & ((tt < tS) | ~hit)
    out = np.where(hit, out, 1.0)  # background outside ball: white-ish room
    is_cap = (hit & under_cap) | cap_hit | top_hit
    out = np.where(is_cap, CAP, out)
    img = out.reshape(n, n)
    return dict(img=img, U=U, V=V, hit=hit.reshape(n, n), cap=is_cap.reshape(n, n),
                down=(down & hit).reshape(n, n), g=g)

def target_on_grid(target, U, V):
    val, inside = target.sample(U, V)
    return val, inside
