"""Cut the static fonts in assets/fonts and studio/fonts from the variable originals.

The engine and the studio need a handful of fixed instances, not the whole
design space. Download the originals from https://github.com/google/fonts
(ofl/archivo and ofl/martianmono), then:

    uv run --with fonttools --with brotli scripts/build-fonts.py <folder with the originals>

Both families are under the SIL Open Font License without a reserved font name.
"""

import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path(sys.argv[1])

# file name, width axis, weight axis. These are drawn into the video.
VIDEO = [
    ("Archivo62-800", 62, 800),
    ("Archivo75-400", 75, 400),
    ("Archivo75-600", 75, 600),
    ("Archivo75-700", 75, 700),
    ("Archivo75-800", 75, 800),
    ("Archivo88-500", 88, 500),
]

# Latin, Latin Extended, Vietnamese, punctuation, currency, arrows, math.
UNICODES = [*range(0x20, 0x250), *range(0x2B0, 0x370), *range(0x1E00, 0x1F00), *range(0x2000, 0x2400), 0xFB01, 0xFB02]


def subset(font, features):
    options = Options()
    options.layout_features = features
    options.notdef_outline = True
    options.hinting = False
    options.name_IDs = ["*"]
    s = Subsetter(options)
    s.populate(unicodes=UNICODES)
    s.subset(font)


def rename(font, family):
    for record in list(font["name"].names):
        if record.nameID in (16, 17, 21, 22, 25):
            font["name"].removeNames(nameID=record.nameID)
        elif record.nameID in (1, 4):
            font["name"].setName(family, record.nameID, record.platformID, record.platEncID, record.langID)
        elif record.nameID == 2:
            font["name"].setName("Regular", 2, record.platformID, record.platEncID, record.langID)
        elif record.nameID == 6:
            font["name"].setName(family.replace(" ", ""), 6, record.platformID, record.platEncID, record.langID)


def write(font, path, flavor=None):
    font.flavor = flavor
    path.parent.mkdir(parents=True, exist_ok=True)
    font.save(path)
    print(f"{path.relative_to(ROOT)}  {path.stat().st_size / 1024:.0f} KB")


archivo = SOURCE / "Archivo[wdth,wght].ttf"
martian = SOURCE / "MartianMono[wdth,wght].ttf"

for name, width, weight in VIDEO:
    font = instantiateVariableFont(TTFont(archivo), {"wdth": width, "wght": weight})
    # Only these two features are read by src/text/shape.ts.
    subset(font, ["kern", "tnum"])
    rename(font, name.replace("-", " "))
    write(font, ROOT / "assets/fonts" / f"{name}.ttf")

ui = TTFont(archivo)
subset(ui, ["kern", "tnum", "ccmp", "mark"])
ui = instantiateVariableFont(ui, {"wdth": 100, "wght": (400, 700)})
write(ui, ROOT / "studio/fonts/Archivo.woff2", "woff2")

mono = instantiateVariableFont(TTFont(martian), {"wdth": 100, "wght": 400})
subset(mono, ["kern", "ccmp"])
write(mono, ROOT / "studio/fonts/MartianMono.woff2", "woff2")
