"""Convert the aircraft models in source/ to glTF 2. Results go to public/models/. Needs Blender 5.3.

Source: Flightradar24/fr24-3d-models (GPL 2), pinned to one commit. Only the shapes are used, no textures.
python3 models/models.py               # all
python3 models/models.py a320 b789     # just these
"""
import json
import subprocess
import sys
import urllib.request

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "source"
BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender"

REPO = "https://raw.githubusercontent.com/Flightradar24/fr24-3d-models/dd53267690c6a4ecbb290a3acf0284333a5d68a9/"
OUT = HERE.parent / "public" / "models"
MAX_TRIANGLES = 40_000

# Source file, then published figures in metres: length, span, height of the fuselage / 2, engine y positions, engine radius,
# and the span to stretch the outer wing to, if the source is a version with a shorter wing
MODELS = {
    "a318": ("a318/a318", 31.44, 34.1, 2.07, [5.75], 1.1),
    "a319": ("a319/a319", 33.84, 34.1, 2.07, [5.75], 1.1),
    "a320": ("a320/a320", 37.57, 34.1, 2.07, [5.75], 1.1),
    "a321": ("a321/320", 44.51, 34.1, 2.07, [5.75], 1.1),
    "a332": ("a332/a330", 58.82, 60.3, 2.82, [9.37], 1.6),
    "a333": ("a333/a330-300", 63.66, 60.3, 2.82, [9.37], 1.6),
    "a343": ("a343/a340-300", 63.69, 60.3, 2.82, [9.37, 19.2], 1.2),
    "a346": ("a346/a340", 75.36, 63.45, 2.82, [9.37, 19.2], 1.4),
    "a359": ("a350/a350", 66.8, 64.75, 3.04, [10.5], 1.85),
    "a388": ("a380/a380", 72.72, 79.75, 4.2, [14.9, 25.7], 1.75),
    "b737": ("b737/737-700", 33.63, 35.8, 2.0, [4.83], 1.05),
    "b738": ("b738/737", 39.47, 35.8, 2.0, [4.83], 1.05),
    "b739": ("b739/737-900", 42.11, 35.8, 2.0, [4.83], 1.05),
    "b752": ("b752/757", 47.32, 38.05, 2.0, [6.5], 1.25),
    "b753": ("b753/757-300", 54.43, 38.05, 2.0, [6.5], 1.25),
    "b762": ("b762/767-200", 48.51, 47.57, 2.7, [7.9], 1.45),
    "b763": ("b763/767", 54.94, 47.57, 2.7, [7.9], 1.45),
    "b764": ("b764/767-400", 61.37, 51.92, 2.7, [7.9], 1.45),
    "b772": ("b772/777", 63.73, 60.93, 3.1, [9.8], 2.0),
    "b773": ("b773/777-300", 73.86, 60.93, 3.1, [9.8], 2.0),
    "b77w": ("b773/777-300", 73.86, 60.93, 3.1, [9.8], 2.0, 64.8),
    "b788": ("b788/787", 56.72, 60.12, 2.97, [9.7], 1.8),
    "b789": ("b789/787-900", 62.81, 60.12, 2.97, [9.7], 1.8),
    "bcs1": ("cs100/cs100", 35.0, 35.1, 1.85, [5.6], 1.2),
    "bcs3": ("cs300/cs300", 38.7, 35.1, 1.85, [5.6], 1.2),
    "e170": ("e170/e170", 29.9, 26.0, 1.68, [4.4], 0.9),
    "e190": ("e190/e190", 36.24, 28.72, 1.68, [4.9], 0.95),
    "crj7": ("crj700/crj700", 32.3, 23.2, 1.35, [2.4], 0.75),
    "crj9": ("crj900/crj900", 36.2, 24.9, 1.35, [2.4], 0.75),
    "citation": ("citation/citation", 14.39, 15.91, 0.8, [1.6], 0.45),
    "pa28": ("pa28/pa28", 7.32, 10.8, 0.6, [], 0),
    "b744": ("b744/747", 70.66, 64.44, 3.9, [11.7, 21.0], 1.35),
    "b748": ("b748/747-8i", 76.25, 68.4, 3.9, [11.7, 21.0], 1.5),
    "dh8d": ("q400/q400", 32.83, 28.4, 1.35, [4.4], 0.6),
    "at76": ("atr42/atr", 22.67, 27.05, 1.4, [4.05], 0.55),
}


def fetch(path, to):
    if not to.exists():
        to.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(REPO + path, timeout=60) as r:
            to.write_bytes(r.read())
    return to


def convert(name):
    path, length, span, radius, engines, engine_r, *stretch = MODELS[name]
    blend = fetch(f"source/{path}.blend", SOURCE / name / f"{name}.blend")
    args = {"name": name, "out": str(OUT / f"{name}.glb"), "length": length, "span": span, "radius": radius,
            "engines": engines, "engine_r": engine_r, "max_triangles": MAX_TRIANGLES,
            "stretch": stretch[0] if stretch else None}
    # The files come from the internet: scripts inside them stay switched off
    done = subprocess.run([BLENDER, "-b", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1", str(blend),
                           "-P", str(HERE / "blender_models.py"), "--", json.dumps(args)], capture_output=True, text=True)
    lines = [l for l in done.stdout.splitlines() if l.startswith("[model] ")]
    if done.returncode or not lines:
        print(f"  {name} FAILED:\n" + "\n".join((done.stdout + done.stderr).splitlines()[-8:]), flush=True)
        return None
    got = json.loads(lines[-1][8:])
    got["bytes"] = (OUT / f"{name}.glb").stat().st_size
    print(f"  {name}: {got['length']:.1f} x {got['span']:.1f} m, source scaled by {got['scale'][0]:.3f} and {got['scale'][1]:.3f}, "
          f"{got['triangles']:,} triangles, {got['bytes'] / 1e6:.2f} MB", flush=True)
    return got


def run(only=None):
    OUT.mkdir(parents=True, exist_ok=True)
    licence = fetch("LICENSE", SOURCE / "LICENSE")
    (OUT / "LICENSE").write_bytes(licence.read_bytes())
    report_file = HERE / "report.json"
    report = json.loads(report_file.read_text()) if report_file.exists() else {}
    names = only or list(MODELS)
    with ThreadPoolExecutor(4) as pool:   # Blender uses one core per file here
        results = dict(zip(names, pool.map(convert, names)))
    report.update({n: r for n, r in results.items() if r})
    report_file.write_text(json.dumps(report, indent=1))
    if failed := [n for n, r in results.items() if not r]:
        raise SystemExit("Failed: " + ", ".join(failed))


if __name__ == "__main__":
    run(sys.argv[1:] or None)
