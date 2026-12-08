"""Keep the upstream brand out of the AsBot user docs and the repository README.

Scans ``docs/{zh,en,ja}`` (``.mdx``/``.md``) and the root ``README.md`` for:

1. the word ``LangBot`` in prose. Fenced code, inline code, URLs, link
   destinations and ``src``/``href`` attribute values are skipped, and so is
   any ``LangBot`` that is part of an identifier (``X-LangBot-Language``,
   ``LangBotPlugin``, ``/LangBot/`` paths), using the same rule as the one-off
   docs rename;
2. upstream addresses anywhere in the file, code included: ``langbot.app``,
   ``langbot.cloud``, ``github.com/langbot-app``,
   ``raw.githubusercontent.com/langbot-app``, ``discord.gg`` and ``qm.qq.com``.

Only identifiers and the license attribution line are allowed. Standard library
only; run from anywhere: ``python3 scripts/gates/check_brand.py``.
"""

from __future__ import annotations

from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
LOCALES = ('zh', 'en', 'ja')

# Also catches "LangBot-based" and the "Langbot" spelling; "X-LangBot-Language"
# stays allowed because the name follows a hyphen.
NAME = re.compile(r'(?<![\w./-])Lang[Bb]ot(?![\w/])', re.ASCII)
UPSTREAM = re.compile(
    r'langbot\.(?:app|cloud)\b|(?:github\.com|githubusercontent\.com)/langbot-app|discord\.gg|qm\.qq\.com',
    re.IGNORECASE,
)
PROTECTED = re.compile(
    r'(`+).+?\1'  # inline code
    r'|<https?://[^>]+>'  # autolinks
    r'|\]\([^)]*\)'  # link and image destinations
    r'|https?://[^\s)\]>"\'`]+'  # bare URLs
    r'|\b(?:src|href)\s*=\s*(?:"[^"]*"|\'[^\']*\')'  # JSX/HTML URL attributes
)
FENCE = re.compile(r'^\s*(`{3,}|~{3,})')

# Identifiers that contain an upstream host but are protocol values, not links.
ALLOWED_IDENTIFIERS = (
    'langbot.app/caller',  # MCP tools/call _meta key (MCP_CALLER_META_KEY)
)
# Whole lines allowed verbatim: the Apache-2.0 attribution in README.md.
ALLOWED_LINES = {
    'README.md': ('基于 LangBot 修改，遵循 Apache License 2.0',),
}


def iter_files() -> list[Path]:
    files = []
    for locale in LOCALES:
        files += [p for p in (ROOT / 'docs' / locale).rglob('*') if p.suffix in ('.mdx', '.md') and p.is_file()]
    readme = ROOT / 'README.md'
    if readme.is_file():
        files.append(readme)
    return sorted(files)


def check_file(path: Path) -> list[str]:
    relative = path.relative_to(ROOT).as_posix()
    allowed_lines = ALLOWED_LINES.get(relative, ())
    problems = []
    fence = None
    for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
        if line.strip() in allowed_lines:
            continue
        stripped = line
        for identifier in ALLOWED_IDENTIFIERS:
            stripped = stripped.replace(identifier, '')
        for match in UPSTREAM.finditer(stripped):
            problems.append(f'{relative}:{number}: upstream address "{match.group(0)}"')

        opening = FENCE.match(line)
        if fence:
            if opening and opening.group(1)[0] == fence[0] and len(opening.group(1)) >= len(fence):
                if not line.strip()[len(opening.group(1)) :].strip():
                    fence = None
            continue
        if opening:
            fence = opening.group(1)
            continue
        prose = PROTECTED.sub(' ', line)
        if NAME.search(prose):
            problems.append(f'{relative}:{number}: "LangBot" in prose: {line.strip()[:120]}')
    return problems


def main() -> int:
    problems = []
    files = iter_files()
    for path in files:
        problems += check_file(path)
    for problem in problems:
        print(problem)
    if problems:
        print(f'check_brand: {len(problems)} problem(s) in {len(files)} files', file=sys.stderr)
        return 1
    print(f'check_brand: OK ({len(files)} files)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
