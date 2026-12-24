"""Assemble a self-hosted Pyodide runtime and the shared renderer."""
import hashlib
import json
from importlib.metadata import distribution
from pathlib import Path
import shutil
import sys
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
import markdown_columns as renderer

runtime = root / 'node_modules/pyodide'
target = root / 'public/wasm'
target.mkdir(exist_ok=True)
for name in ['pyodide.js', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']:
    shutil.copyfile(runtime / name, target / name)

version = json.loads((runtime / 'package.json').read_text())['version']
pillow = json.loads((runtime / 'pyodide-lock.json').read_text())['packages']['pillow']
wheel = target / pillow['file_name']
if not wheel.exists() or hashlib.sha256(wheel.read_bytes()).hexdigest() != pillow['sha256']:
    with urlopen(f'https://cdn.jsdelivr.net/pyodide/v{version}/full/{wheel.name}', timeout=60) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != pillow['sha256']:
        raise ValueError('Invalid Pillow wheel checksum')
    wheel.write_bytes(data)

with ZipFile(target / 'renderer.zip', 'w', ZIP_DEFLATED) as bundle:
    bundle.write(root / 'markdown_columns.py', 'markdown_columns.py')
    bundle.write(root / 'scripts/browser-render.py', 'browser_render.py')
    for package in ('reportlab', 'mistune', 'pyphen', 'charset_normalizer'):
        dist = distribution(package)
        for path in dist.files:
            if path.parts[0] == package and (path.suffix == '.py' or path.name.endswith('en_US.dic') or path.name.endswith('en_US.txt')):
                bundle.write(dist.locate_file(path), str(path))
            elif '.dist-info' in path.parts[0] and ('license' in str(path).lower() or path.name == 'METADATA'):
                bundle.write(dist.locate_file(path), str(path))
    for face in ('sans', 'serif'):
        for index, name in enumerate(renderer.font_names(face)):
            bundle.writestr(name + '.ttf', renderer.prepare_font(face, index, name))
