"""Inventário estático reproduzível. Não acessa serviços nem dados de usuários."""
from pathlib import Path
from html.parser import HTMLParser
import json
import subprocess
import gzip

root = Path(__file__).resolve().parents[1]
class Entry(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
    def handle_starttag(self, tag, attrs):
        if tag == 'script':
            src = dict(attrs).get('src')
            if src:
                self.scripts.append(src)

parser = Entry()
parser.feed((root / 'index.html').read_text())
local = set()
for src in parser.scripts:
    clean = src.split('?')[0].split('#')[0]
    if clean.startswith(('https:', 'http:', '//', 'data:')):
        continue
    file = (root / clean.lstrip('/')).resolve()
    if file.is_relative_to(root) and file.is_file():
        local.add(file)
sizes = [(str(p.relative_to(root)), p.stat().st_size) for p in local]
def git(*args):
    return subprocess.check_output(['git', *args], cwd=root, text=True).strip()
result = {
    'commit': git('rev-parse', '--short', 'HEAD'),
    'scripts_referenciados': len(parser.scripts),
    'arquivos_locais_distintos': len(local),
    'bytes_fontes': sum(n for _, n in sizes),
    'gzip_individual_fontes_bytes': sum(len(gzip.compress(p.read_bytes(), mtime=0)) for p in local),
    'maiores_scripts': sorted(sizes, key=lambda x: (-x[1], x[0]))[:8],
    'versao': (root / 'version.txt').read_text().strip(),
    'limite': 'Fontes locais distintas. Não mede distribuição minificada, cache, rede, execução ou produção.'
}
print(json.dumps(result, ensure_ascii=False, indent=2))
