"""Copy the fresh raw screenshots into the website as JPEGs (same sizes)."""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'store' / 'listing' / 'raw'
OUT = ROOT / 'docs' / 'img'
for name in ['page-filled', 'panel-cart', 'panel-plan', 'panel-preview', 'panel-result']:
    Image.open(RAW / f'{name}.png').convert('RGB').save(OUT / f'{name}.jpg', quality=86)
    print('docs/img/' + name + '.jpg')
