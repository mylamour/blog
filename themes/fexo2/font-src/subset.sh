#!/bin/sh
# 依赖：pip3 install fonttools brotli pyyaml
set -e
cd "$(dirname "$0")"
python3 make-charset.py
python3 -m fontTools.subset fzssjt.ttf \
  --text-file=charset.txt \
  --flavor=woff2 \
  --no-hinting --desubroutinize \
  --output-file=../source/fonts/fzshusong-subset.woff2
ls -lh ../source/fonts/fzshusong-subset.woff2

# The web font has a one-year cache lifetime. Bump both URLs together.
python3 - <<'PY'
from pathlib import Path
import hashlib, re
font = Path('../source/fonts/fzshusong-subset.woff2')
version = hashlib.sha256(font.read_bytes()).hexdigest()[:8]
for name in ('../layout/_partial/head.ejs', '../source/sass/_fonts.scss'):
    source = Path(name)
    text, count = re.subn(r'fzshusong-subset\.woff2(?:\?v=[a-f0-9]+)?',
                          font.name + '?v=' + version, source.read_text(encoding='utf8'))
    if count != 1:
        raise SystemExit(f'Expected one font URL in {name}')
    source.write_text(text, encoding='utf8')
PY
echo "Run npm run build:theme from the repository root to refresh the stylesheet."
