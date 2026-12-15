"""Reference cases from the kill-test model (bw.py, copied unchanged from the kill-test) for test/parity.mjs.
Writes, per case, the target (PIL Arial Bold, 8-bit PGM), the Python print (float32, 0.5 mm, A4 as in run.py) and the
Python grey views (float32) at the kill-test's perturbations, plus manifest.json with every number the JS must match.
usage: python3 test/ref/ref.py <outdir>"""
import sys, os, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bw

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
R = 35.0; E = 30.0; D = 500.0; N = 200
WT = [-0.6048, 0.6048, -0.7441411764705882, -0.44174117647058825]
TEXTS = ["MERRY XMAS", "NOEL 2026", "HI MOM", "LOVE YOU", "JOY", "HO HO HO", "TO ANNA", "PEACE!", "FR"]
CASES = {
    "nominal": {}, "e-10": dict(de=-10.), "e+10": dict(de=10.), "az+15": dict(az=15.), "az-15": dict(az=-15.),
    "D300": dict(D=300.), "D800": dict(D=800.), "dr-1": dict(dr=-1.), "dr+1": dict(dr=1.), "place(0,3)": dict(place=[0., 3.]),
    "place(3,0)": dict(place=[3., 0.]), "cap60": dict(cap=60.), "oblate1.04": dict(obl=1.04),
    "cornerA": dict(de=-10., az=15., D=300., dr=-1., place=[3., -3.], cap=30.),
    "cornerB": dict(de=10., az=-15., D=800., dr=-1., place=[3., -3.], cap=30.),
}
def box(r, shrink):
    b = [x * r for x in WT]; cv = (b[2] + b[3]) / 2; hw = (b[1] - b[0]) / 2 * shrink; hh = (b[3] - b[2]) / 2 * shrink
    return (-hw, hw, cv - hh, cv + hh)
items = [(t, R, 1.0) for t in TEXTS] + [("MERRY XMAS", 30.0, 1.0), ("MERRY XMAS", 50.0, 0.7)]
man = dict(E=E, D=D, N=N, items=[])
for k, (s, r, shrink) in enumerate(items):
    img, _ = bw.text_image(s)
    tgt = bw.Target(img, box(r, shrink))
    img.save(os.path.join(OUT, f"t{k}.pgm"))
    off = (-105.0, -297.0 + 60.0) if r <= 40 else (-150.0, -300.0)
    sheet = bw.A4 if r <= 40 else (300.0, 360.0)
    pr = bw.make_print(tgt, r, E, D, px_mm=0.5, sheet=sheet, sheet_off=off)
    pr["img"].astype(np.float32).tofile(os.path.join(OUT, f"p{k}.f32"))
    half = 1.12 * r
    g = np.linspace(-half, half, N); U, V = np.meshgrid(g, g[::-1])
    tv, tin = tgt.sample(U, V); tink = (tv < 0.5) & tin
    it = dict(text=s, r=r, shrink=shrink, box=list(tgt.box), off=list(off), sheet=list(sheet),
              shape=list(pr["img"].shape), cases={})
    for cn, p in CASES.items():
        v = bw.render_view(pr, r + p.get('dr', 0.), E + p.get('de', 0.), p.get('D', D), p.get('az', 0.), tuple(p.get('place', (0., 0.))),
                           p.get('obl', 1.0), p.get('cap', 0.), half=half, n=N)
        v["img"].astype(np.float32).tofile(os.path.join(OUT, f"v{k}_{cn}.f32"))
        rink = v["img"] < 0.3
        u = (tink | rink).sum()
        it["cases"][cn] = dict(p=p, iou_raw=float((tink & rink).sum() / u) if u else 1.0)
    man["items"].append(it)
    print(k, s, r, {c: round(x["iou_raw"], 3) for c, x in it["cases"].items()}, flush=True)
json.dump(man, open(os.path.join(OUT, "manifest.json"), "w"), indent=1)
