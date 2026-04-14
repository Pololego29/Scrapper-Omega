"""
Script utilitaire pour générer les icônes PNG depuis un SVG.
Nécessite: pip install cairosvg  (ou Pillow + pip install pillow)
Lancez-le une fois puis supprimez-le.
"""
import struct, zlib, base64

def make_png(size, bg=(13, 13, 26), fg=(212, 175, 55)):
    """Génère un PNG minimaliste (carré coloré avec un ⌚ simplifié)."""
    w = h = size
    # RGBA row: couleur de fond, avec un cercle central couleur or
    cx, cy, r = w // 2, h // 2, int(w * 0.35)

    rows = []
    for y in range(h):
        row = [0]  # filtre PNG
        for x in range(w):
            dx, dy = x - cx, y - cy
            if dx*dx + dy*dy <= r*r:
                row += [fg[0], fg[1], fg[2], 255]
            else:
                row += [bg[0], bg[1], bg[2], 255]
        rows.append(bytes(row))

    raw = b''.join(rows)
    compressed = zlib.compress(raw, 9)

    def chunk(name, data):
        c = name + data
        return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)

    ihdr_data = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', ihdr_data)
    png += chunk(b'IDAT', compressed)
    png += chunk(b'IEND', b'')
    return png

import os
base = os.path.dirname(__file__)
for size in [16, 48, 128]:
    path = os.path.join(base, 'icons', f'icon{size}.png')
    with open(path, 'wb') as f:
        f.write(make_png(size))
    print(f'Créé : {path}')
