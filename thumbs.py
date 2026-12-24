import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import av
from PIL import Image

URL = os.environ["VIDEO_URL"].strip()
IV = int(os.environ.get("INTERVAL", "10"))  # segundos entre miniaturas
W = int(os.environ.get("THUMB_W", "160"))  # largura da miniatura
COLS = int(os.environ.get("COLS", "10"))
ROWS = int(os.environ.get("ROWS", "10"))
WORKERS = int(os.environ.get("WORKERS", "4"))  # conexoes paralelas
OUT = os.environ.get("OUT_DIR", "out")
WRITE_VTT = os.environ.get("WRITE_VTT", "0").strip().lower() in ("1", "true", "yes")

OPTS = {
    "multiple_requests": "1",  # reaproveita a conexao HTTP
    "reconnect": "1",
    "reconnect_streamed": "1",
    "reconnect_delay_max": "5",
}


def open_video():
    if URL.startswith(("http://", "https://")):
        return av.open(URL, options=OPTS, timeout=30)
    return av.open(URL)


# metadados: abre uma vez, le so o indice do arquivo
c = open_video()
st = c.streams.video[0]
if c.duration:
    dur = c.duration / av.time_base
else:
    dur = float(st.duration * st.time_base)
cc = getattr(st, "cctx", None) or st.codec_context  # compativel com versoes do PyAV
H = max(2, round(W * cc.height / cc.width / 2) * 2)  # mantem a proporcao
c.close()

total = max(1, math.ceil(dur / IV))
per = COLS * ROWS
print(f"duração={dur:.1f}s miniaturas={total} tamanho={W}x{H}")


def grab(indices):
    """Cada worker abre o video uma vez e faz seeks nessa conexao."""
    c = open_video()
    st = c.streams.video[0]
    res = {}
    for i in indices:
        t = min(i * IV, max(dur - 0.5, 0))
        img = None
        for _ in range(2):  # uma nova tentativa se falhar
            try:
                c.seek(int(t / st.time_base), stream=st, backward=True)
                for frame in c.decode(st):  # decodifica 1 frame e para
                    img = frame.to_image().resize((W, H), Image.BILINEAR)
                    break
                if img:
                    break
            except Exception as e:
                print(f"miniatura {i}: {type(e).__name__}", file=sys.stderr)
        res[i] = img
    c.close()
    return res


chunks = [range(k, total, WORKERS) for k in range(WORKERS)]
thumbs = {}
with ThreadPoolExecutor(WORKERS) as ex:
    for part in ex.map(grab, chunks):
        thumbs.update(part)

missing = sum(1 for i in range(total) if thumbs.get(i) is None)
if missing > total * 0.2:
    sys.exit(f"{missing}/{total} miniaturas falharam")

# miniaturas que falharam repetem a anterior (ou ficam pretas)
prev = Image.new("RGB", (W, H))
ordered = []
for i in range(total):
    img = thumbs.get(i) or prev
    ordered.append(img)
    prev = img

# sprites
os.makedirs(OUT, exist_ok=True)
pad_len = max(3, len(str(math.ceil(total / per))))
num_sprites = math.ceil(total / per)
for s in range(num_sprites):
    chunk = ordered[s * per : (s + 1) * per]
    sheet = Image.new("RGB", (COLS * W, math.ceil(len(chunk) / COLS) * H))
    for k, im in enumerate(chunk):
        sheet.paste(im, ((k % COLS) * W, (k // COLS) * H))
    sheet.save(f"{OUT}/sprite_{s + 1:0{pad_len}d}.webp", quality=65, method=6)


def fmt(sec):
    ms = int(round(sec * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02}.{ms:03}"


if WRITE_VTT:
    lines = ["WEBVTT", ""]
    for i in range(total):
        start, end = i * IV, min(i * IV + IV, dur)
        s, k = divmod(i, per)
        x, y = (k % COLS) * W, (k // COLS) * H
        lines.append(f"{fmt(start)} --> {fmt(end)}")
        lines.append(f"sprite_{s + 1:0{pad_len}d}.webp#xywh={x},{y},{W},{H}")
        lines.append("")
    with open(f"{OUT}/thumbs.vtt", "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

with open(f"{OUT}/meta.json", "w", encoding="utf-8") as f:
    json.dump(
        {
            "duration": dur,
            "interval": IV,
            "total": total,
            "thumb": [W, H],
            "cols": COLS,
            "rows": ROWS,
            "sprites": num_sprites,
            "missing": missing,
        },
        f,
    )
print(f"ok: {num_sprites} sprites, {missing} falhas")