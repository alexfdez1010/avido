"""Generates every app icon from the Fraunces font.

Run: uv run --with pillow python tools/make-icons.py
Then refresh the images that contain the icon with scripts/prepare-play-assets.py and
scripts/generate-social-images.py. The notification icon is not made here: it is the mascot, drawn
in assets/images/notification-icon.svg.
"""
from PIL import Image, ImageDraw, ImageFont
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, 'node_modules/@expo-google-fonts/fraunces/900Black_Italic/Fraunces_900Black_Italic.ttf')
INK = (16, 14, 11, 255)
PAPER = (243, 237, 226, 255)
EMBER = (61, 214, 140, 255)
WHITE = (255, 255, 255, 255)
CLEAR = (0, 0, 0, 0)
SAMPLES = 4


def mark(s, color, accent):
    """The letter and its accent on a square of side s, wherever they fall."""
    img = Image.new('RGBA', (s, s), CLEAR)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT, int(s * 0.62))
    box = d.textbbox((0, 0), 'a', font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((s - w) / 2 - box[0], (s - h) / 2 - box[1] + s * 0.07), 'a', font=font, fill=color)
    cx, cy = s * 0.6, s / 2 - h / 2 - s * 0.005
    length, thick = s * 0.16, s * 0.055
    bar = Image.new('RGBA', (s, s), CLEAR)
    ImageDraw.Draw(bar).rounded_rectangle(
        (cx - length / 2, cy - thick / 2, cx + length / 2, cy + thick / 2), radius=thick / 2, fill=accent)
    img.alpha_composite(bar.rotate(38, center=(cx, cy), resample=Image.BICUBIC))
    return img


def centre(img):
    """The point that looks like the middle of the mark.

    The accent is thin and the letter heavy, so the middle of the box leaves the letter low and the
    centre of mass leaves the accent high. The point halfway between them looks centred.
    """
    alpha = img.getchannel('A')
    left, top, right, bottom = alpha.point(lambda v: 255 if v > 127 else 0).getbbox()
    columns = alpha.resize((alpha.width, 1), Image.BOX).convert('F').tobytes('raw', 'F')
    rows = alpha.resize((1, alpha.height), Image.BOX).convert('F').tobytes('raw', 'F')

    def mass(raw):
        values = memoryview(raw).cast('f')
        return sum((i + 0.5) * v for i, v in enumerate(values)) / sum(values)

    return ((left + right) / 2 + mass(columns)) / 2, ((top + bottom) / 2 + mass(rows)) / 2


def icon(path, size, scale, color=PAPER, accent=EMBER, bg=CLEAR, radius=0.0, mode='RGBA'):
    s = size * SAMPLES
    glyph = mark(round(s * scale), color, accent)
    cx, cy = centre(glyph)
    layer = Image.new('RGBA', (s, s), CLEAR)
    # paste, unlike alpha_composite, takes a mark that is larger than the canvas.
    layer.paste(glyph, (round(s / 2 - cx), round(s / 2 - cy)))
    img = Image.new('RGBA', (s, s), CLEAR if radius else bg)
    if radius:
        ImageDraw.Draw(img).rounded_rectangle((0, 0, s - 1, s - 1), radius=s * radius, fill=bg)
    img.alpha_composite(layer)
    img.resize((size, size), Image.LANCZOS).convert(mode).save(os.path.join(ROOT, path), optimize=True)


icon('assets/images/icon.png', 1024, 1.0, bg=INK)
icon('site/assets/icon.png', 1024, 1.0, bg=INK)
icon('assets/images/android-icon-foreground.png', 1024, 0.62)
icon('assets/images/android-icon-monochrome.png', 1024, 0.62, WHITE, WHITE)
icon('assets/images/splash-icon.png', 512, 0.9)
icon('assets/images/favicon.png', 48, 1.0, bg=INK)
icon('public/icons/splash.png', 512, 0.9)
icon('public/icons/apple-touch-icon.png', 180, 1.35, bg=INK, mode='RGB')
for side in (192, 512):
    icon(f'public/icons/icon-{side}.png', side, 1.35, bg=INK, radius=0.22)
    icon(f'public/icons/maskable-{side}.png', side, 1.0, bg=INK, mode='RGB')
