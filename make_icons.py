"""Draws the app icons with the standard library only: a lamp half sunk in a tide."""
import math, struct, zlib
BG, LAMP, SEA = (18, 50, 58), (244, 165, 138), (127, 196, 184)
def mix(a, b, k):
    k = max(0, min(1, k)); return tuple(round(x + (y - x) * k) for x, y in zip(a, b))
for n in (180, 192, 512):
    rows = b""
    for y in range(n):
        rows += b"\0"
        for x in range(n):
            u, v = (x + .5) / n, (y + .5) / n
            c = mix(BG, LAMP, (.19 - math.hypot(u - .5, v - .46)) * n + .5)
            c = mix(c, SEA, (v - (.56 + .045 * math.sin(u * 2 * math.pi * 1.25 + .6))) * n + .5)
            rows += bytes(c)
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    open(f"icon-{n}.png", "wb").write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))
