"""Tiny QR encoder: byte mode, error level L, versions 1-5 (up to 106 characters)."""
SPEC = {1: (19, 7), 2: (34, 10), 3: (55, 15), 4: (80, 20), 5: (108, 26)}
EXP, LOG = [0] * 512, [0] * 256
x = 1
for i in range(255):
    EXP[i], LOG[x] = x, i
    x = (x << 1) ^ (0x11D if x & 0x80 else 0)
for i in range(255, 512):
    EXP[i] = EXP[i - 255]


def _mul(a, b):
    return EXP[LOG[a] + LOG[b]] if a and b else 0


def _ecc(data, n):
    gen = [1]
    for i in range(n):
        nxt = [0] * (len(gen) + 1)
        for j, c in enumerate(gen):
            nxt[j] ^= c
            nxt[j + 1] ^= _mul(c, EXP[i])
        gen = nxt
    rem = list(data) + [0] * n
    for i in range(len(data)):
        f = rem[i]
        if f:
            for j, c in enumerate(gen):
                rem[i + j] ^= _mul(c, f)
    return rem[len(data):]


MASKS = [lambda r, c: (r + c) % 2 == 0, lambda r, c: r % 2 == 0, lambda r, c: c % 3 == 0, lambda r, c: (r + c) % 3 == 0,
         lambda r, c: (r // 2 + c // 3) % 2 == 0, lambda r, c: (r * c) % 2 + (r * c) % 3 == 0,
         lambda r, c: ((r * c) % 2 + (r * c) % 3) % 2 == 0, lambda r, c: ((r + c) % 2 + (r * c) % 3) % 2 == 0]


def _penalty(m):
    n, p = len(m), 0
    for rows in (m, [list(c) for c in zip(*m)]):
        for row in rows:
            run = 1
            for i in range(1, n + 1):
                if i < n and row[i] == row[i - 1]:
                    run += 1
                else:
                    p += run - 2 if run >= 5 else 0
                    run = 1
            s = "".join(map(str, row))
            p += 40 * sum(s.startswith(k, i) for i in range(n) for k in ("10111010000", "00001011101"))
    p += 3 * sum(m[r][c] == m[r][c + 1] == m[r + 1][c] == m[r + 1][c + 1] for r in range(n - 1) for c in range(n - 1))
    dark = sum(map(sum, m)) * 100 / (n * n)
    return p + 10 * int(abs(dark - 50) // 5)


def matrix(text):
    raw = text.encode()
    ver = next((v for v, (d, _) in SPEC.items() if len(raw) + 2 <= d), None)
    if ver is None:
        raise ValueError("Address too long for a QR code")
    d, e = SPEC[ver]
    bits = "0100" + format(len(raw), "08b") + "".join(format(b, "08b") for b in raw)
    bits += "0" * min(4, d * 8 - len(bits))
    bits += "0" * (-len(bits) % 8)
    data = [int(bits[i:i + 8], 2) for i in range(0, len(bits), 8)]
    pads = [0xEC, 0x11]
    data += [pads[i % 2] for i in range(d - len(data))]
    stream = "".join(format(b, "08b") for b in data + _ecc(data, e))
    n = 17 + 4 * ver
    m = [[None] * n for _ in range(n)]

    def finder(r0, c0):
        for r in range(-1, 8):
            for c in range(-1, 8):
                if 0 <= r0 + r < n and 0 <= c0 + c < n:
                    ring = max(abs(r - 3), abs(c - 3))
                    m[r0 + r][c0 + c] = int(ring in (0, 1, 3))
    finder(0, 0), finder(0, n - 7), finder(n - 7, 0)
    if ver > 1:
        k = n - 7
        for r in range(-2, 3):
            for c in range(-2, 3):
                m[k + r][k + c] = int(max(abs(r), abs(c)) != 1)
    for i in range(8, n - 8):
        m[6][i] = m[i][6] = int(i % 2 == 0)
    fa = [(8, i) for i in (0, 1, 2, 3, 4, 5, 7, 8)] + [(i, 8) for i in (7, 5, 4, 3, 2, 1, 0)]
    fb = [(n - 1 - i, 8) for i in range(7)] + [(8, n - 8 + i) for i in range(8)]
    for r, c in fa + fb:
        m[r][c] = 0
    m[n - 8][8] = 1
    free, up, c = [], True, n - 1
    while c > 0:
        if c == 6:
            c -= 1
        for r in (range(n - 1, -1, -1) if up else range(n)):
            for cc in (c, c - 1):
                if m[r][cc] is None:
                    free.append((r, cc))
        up, c = not up, c - 2
    best = None
    for k, f in enumerate(MASKS):
        t = [row[:] for row in m]
        for i, (r, c) in enumerate(free):
            t[r][c] = (int(stream[i]) if i < len(stream) else 0) ^ int(f(r, c))
        v = (1 << 3) | k
        rem = v << 10
        for i in range(14, 9, -1):
            if rem >> i & 1:
                rem ^= 0x537 << (i - 10)
        code = format((v << 10 | rem) ^ 0x5412, "015b")
        for i in range(15):
            t[fa[i][0]][fa[i][1]] = t[fb[i][0]][fb[i][1]] = int(code[i])
        t[n - 8][8] = 1
        p = _penalty(t)
        if best is None or p < best[0]:
            best = (p, t)
    return best[1]


def qr_svg(text):
    m = matrix(text)
    n = len(m) + 8
    d = "".join("M%d %dh1v1h-1z" % (c + 4, r + 4) for r, row in enumerate(m) for c, v in enumerate(row) if v)
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h%dv%dH0z"/><path d="%s"/></svg>' % (n, n, n, n, d)
