"""Step 3: render with Blender, without its window. Results go to work/<quality>/render."""
import json
import subprocess
import sys

from common import CFG, WORK

BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender"


def blender(quality, **over):
    q = CFG["quality"][quality]
    out = WORK / quality / over.pop("folder", "render")
    out.mkdir(parents=True, exist_ok=True)
    args = {"work": str(WORK / quality), "out": str(out), "cfg": CFG, "width": q["width"], "height": q["height"],
            "samples": q["samples"], "parts": ["houses", "trees"], "shots": ["distance", "day", "dusk", "night"], **over}
    log = out / ("sky.log" if over.get("sky_only") else "render.log")
    with log.open("w") as f:
        code = subprocess.run([BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "-P",
                               str(WORK.__class__(__file__).parent / "blender_render.py"), "--", json.dumps(args)],
                              stdout=f, stderr=subprocess.STDOUT).returncode
    lines = log.read_text().splitlines()
    print("\n".join("  " + l for l in lines if l.startswith("[tower")))
    if code:
        sys.exit("Blender failed:\n" + "\n".join(lines[-25:]))
    return out


def run(quality, only=None):
    over = {"shots": only} if only else {}
    blender(quality, sky_only=True, **over)
    blender(quality, **over)
