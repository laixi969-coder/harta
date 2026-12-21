"""Rebuild the landing page's variable font from Adobe's Source Han Sans CN."""
from pathlib import Path
import sys

from fontTools import subset

root = Path(__file__).resolve().parents[1]
sources = [
    "login.html", "js/landing.js", "js/landing-demo.js", "js/eyes.js",
    "css/landing-page.css", "css/landing-demo.css", "lib/auth.mjs",
]
text = "".join((root / file).read_text(encoding="utf-8") for file in sources)
# Keep ASCII for email entry, the password mask and the server's rate limit message.
text += "•试的次数太多，过几分钟再来" + "".join(map(chr, range(32, 127)))

options = subset.Options()
options.name_IDs = ["*"]
font = subset.load_font(sys.argv[1], options)
builder = subset.Subsetter(options)
builder.populate(text=text)
builder.subset(font)

# Rename the derivative and named weight instances, preserving Adobe's attribution.
names = font["name"]
for record in names.names:
    if record.nameID in (1, 3, 4, 6) or record.nameID >= 256:
        value = record.toUnicode().replace("Source Han Sans CN VF", "Harta Landing Sans")
        record.string = value.replace("SourceHanSansCNVF", "HartaLandingSans").encode(record.getEncoding())
license_text = (root / "fonts/landing-sans-OFL.txt").read_text(encoding="utf-8")
names.setName(license_text, 13, 3, 1, 0x409)

output = root / "css/fonts/landing-sans.woff2"
output.parent.mkdir(exist_ok=True)
font.flavor = "woff2"
font.save(output)
