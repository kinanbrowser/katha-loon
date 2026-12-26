#!/usr/bin/env python3
"""Combine selected e2e screenshots into one grid (<= 2600px wide, < 3MB). Usage: make-grid.py <screens_dir> <out.png>"""
import sys, os
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]
NAMES = ['ar-light-00-login', 'ar-light-02-dashboard', 'ar-light-03-work-orders-board', 'ar-light-04-work-order',
         'ar-light-07-quotation', 'ar-light-09-receipt-new', 'ar-light-10-receipt-posted', 'ar-light-15-cashboxes',
         'ar-light-17-supplier-statement', 'ar-light-19-employee', 'ar-light-24-payroll-posted', 'ar-light-26-report-trial-balance',
         'ar-light-28-settings-company', 'ar-light-32-users', 'ar-light-40-palette', 'ar-light-42-print-dialog',
         'ar-dark-00-login', 'ar-dark-02-dashboard', 'ar-dark-03-work-orders-board', 'ar-dark-10-receipt-posted',
         'ar-dark-17-supplier-statement', 'ar-dark-45-confirm-cancel', 'en-light-02-dashboard', 'en-dark-04-work-order']
COLS, W = 4, 640
H = int(W * 900 / 1440); CAP = 22; PAD = 8
files = [os.path.join(src, n + '.png') for n in NAMES if os.path.exists(os.path.join(src, n + '.png'))]
rows = (len(files) + COLS - 1) // COLS
G = Image.new('RGB', (COLS * W + (COLS + 1) * PAD, rows * (H + CAP) + (rows + 1) * PAD), (226, 232, 231))
d = ImageDraw.Draw(G)
try: font = ImageFont.truetype('DejaVuSans.ttf', 13)
except Exception: font = ImageFont.load_default()
for i, f in enumerate(files):
    im = Image.open(f).convert('RGB').resize((W, H), Image.LANCZOS)
    x = PAD + (i % COLS) * (W + PAD); y = PAD + (i // COLS) * (H + CAP + PAD)
    G.paste(im, (x, y + CAP)); d.text((x + 4, y + 4), os.path.basename(f)[:-4], fill=(15, 31, 29), font=font)
G = G.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
G.save(out, optimize=True)
print(out, G.size, os.path.getsize(out) // 1024, 'KB', len(files), 'screens')
