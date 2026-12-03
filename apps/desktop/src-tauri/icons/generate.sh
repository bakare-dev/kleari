#!/bin/sh
# Rebuilds every raster brand asset from the SVGs in this folder (kleari.svg = app icon,
# tray.svg = menu-bar template). Needs rsvg-convert, iconutil and python3 (macOS).
set -eu
cd "$(dirname "$0")"

rsvg-convert -w 1024 -h 1024 kleari.svg -o icon.png

set_dir=$(mktemp -d)/Kleari.iconset
mkdir -p "$set_dir"
for size in 16 32 128 256 512; do
  rsvg-convert -w "$size" -h "$size" kleari.svg -o "$set_dir/icon_${size}x${size}.png"
  rsvg-convert -w "$((size * 2))" -h "$((size * 2))" kleari.svg -o "$set_dir/icon_${size}x${size}@2x.png"
done
iconutil -c icns "$set_dir" -o icon.icns

# Menu-bar template: @1x and @2x PNGs for reference, and the raw 44x44 RGBA the app embeds.
rsvg-convert -w 22 -h 22 tray.svg -o tray-template.png
rsvg-convert -w 44 -h 44 tray.svg -o tray-template@2x.png
python3 - <<'PY'
import struct, zlib
data = open("tray-template@2x.png", "rb").read()
assert data[:8] == b"\x89PNG\r\n\x1a\n"
pos, idat, header = 8, b"", None
while pos < len(data):
    length, kind = struct.unpack(">I4s", data[pos:pos + 8])
    body = data[pos + 8:pos + 8 + length]
    if kind == b"IHDR":
        header = struct.unpack(">IIBBBBB", body)
    elif kind == b"IDAT":
        idat += body
    pos += 12 + length
width, height, depth, colour, _, _, interlace = header
assert (width, height, depth, colour, interlace) == (44, 44, 8, 6, 0), header
raw, stride, out, previous = zlib.decompress(idat), width * 4, bytearray(), bytearray(width * 4)
for row in range(height):
    start = row * (stride + 1)
    filt, line = raw[start], bytearray(raw[start + 1:start + 1 + stride])
    for i in range(stride):
        a = line[i - 4] if i >= 4 else 0
        b, c = previous[i], (previous[i - 4] if i >= 4 else 0)
        if filt == 1: line[i] = (line[i] + a) & 255
        elif filt == 2: line[i] = (line[i] + b) & 255
        elif filt == 3: line[i] = (line[i] + (a + b) // 2) & 255
        elif filt == 4:
            p = a + b - c
            pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
            pred = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
            line[i] = (line[i] + pred) & 255
    out += line
    previous = line
open("tray.rgba", "wb").write(out)
PY
echo "icons rebuilt"
