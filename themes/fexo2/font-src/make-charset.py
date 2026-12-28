#!/usr/bin/env python3
"""Build the typeface used by the wordmark, slogan and optional home menu.

Run subset.sh after changing the blog name, slogan or menu. The biography,
post titles and body use other fonts. The separate extension supplies 開.
"""
from pathlib import Path
import string

import yaml

HERE = Path(__file__).resolve().parent
theme = yaml.safe_load((HERE.parent / '_config.yml').read_text('utf-8'))
labels = [theme['blog_name'], theme['slogan']]
labels.extend(link['name'] for link in theme.get('home_nav', []))
characters = set(''.join(labels) + string.printable + '，。？！「」《》·—…')
text = ''.join(sorted(c for c in characters if c.isprintable() and c != '開'))
out = HERE / 'charset.txt'
out.write_text(text, 'utf-8')
print(f'{len(text)} chars -> {out}')
