"""AsBot bundled plugins: official plugins shipped from the in-tree ``plugins/``.

The list lives in ``asbot/bundled-plugins.txt`` (one directory under
``plugins/`` per line). Packages are built on demand from that source tree
with the SDK packager ``lbp build`` uses, so a source checkout and the Docker
image (which copies the listed directories) need no separate build step and
never reach the upstream marketplace.
"""

from __future__ import annotations

import base64
import hashlib
import io
import zipfile
import mimetypes
import subprocess
import sys
import typing
from pathlib import Path
from tempfile import TemporaryDirectory

import yaml

from ..utils import paths

LIST_FILE = 'asbot/bundled-plugins.txt'
PLUGINS_DIR = 'plugins'
_ICON_MAX_BYTES = 256 * 1024


class BundledPluginNotFound(LookupError):
    """The requested plugin is not in the bundled list."""


def _entries() -> list[str]:
    list_path = Path(paths.get_resource_path(LIST_FILE))
    if not list_path.is_file():
        return []
    entries = []
    for line in list_path.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#'):
            entries.append(line)
    return entries


def _plugin_root(entry: str) -> Path | None:
    base = Path(paths.get_resource_path(PLUGINS_DIR)).resolve()
    root = (base / entry).resolve()
    if not root.is_relative_to(base) or not (root / 'manifest.yaml').is_file():
        return None
    return root


def _read_yaml(path: Path) -> dict:
    data = yaml.safe_load(path.read_text(encoding='utf-8'))
    return data if isinstance(data, dict) else {}


def _component_files(root: Path, group: dict) -> list[Path]:
    files = [root / item for item in group.get('fromFiles', []) or []]
    for item in group.get('fromDirs', []) or []:
        directory = root / str(item.get('path', ''))
        if directory.is_dir():
            files.extend(sorted(directory.glob('*.yaml')))
    return [path for path in files if path.resolve().is_relative_to(root) and path.is_file()]


def _icon_data_url(root: Path, icon: typing.Any) -> str:
    if not isinstance(icon, str) or not icon:
        return ''
    path = (root / icon).resolve()
    if not path.is_relative_to(root) or not path.is_file() or path.stat().st_size > _ICON_MAX_BYTES:
        return ''
    mime = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
    return f'data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}'


def _describe(root: Path) -> dict:
    manifest = _read_yaml(root / 'manifest.yaml')
    metadata = manifest.get('metadata') or {}
    components: dict[str, int] = {}
    runner_usages: list[str] = []
    for kind, group in ((manifest.get('spec') or {}).get('components') or {}).items():
        if not isinstance(group, dict):
            continue
        files = _component_files(root, group)
        if files:
            components[str(kind)] = len(files)
        if kind == 'Runner':
            for path in files:
                for usage in (_read_yaml(path).get('spec') or {}).get('usages') or []:
                    if usage not in runner_usages:
                        runner_usages.append(usage)
    return {
        'author': str(metadata.get('author') or ''),
        'name': str(metadata.get('name') or ''),
        'version': str(metadata.get('version') or ''),
        'label': metadata.get('label') or {},
        'description': metadata.get('description') or {},
        'icon': _icon_data_url(root, metadata.get('icon')),
        'components': components,
        'runner_usages': runner_usages,
    }


# Before LOCAL installs recorded their origin, this exact 0.2.20 package
# was shipped in-tree. ZIP timestamps vary between builds; compare the
# complete ordered filenames and file contents rather than the archive bytes.
def matches_legacy_local_agent(package: bytes) -> bool:
    """Identify the unmarked shipped package without trusting a local manifest alone."""
    digest = hashlib.sha256()
    try:
        with zipfile.ZipFile(io.BytesIO(package)) as archive:
            files = sorted((i for i in archive.infolist() if not i.is_dir()), key=lambda i: i.filename)
            if len(files) != 56 or sum(i.file_size for i in files) != 1111863:
                return False
            for entry in files:
                digest.update(entry.filename.encode() + b'\0' + hashlib.sha256(archive.read(entry)).digest())
    except zipfile.BadZipFile:
        return False
    return digest.hexdigest() == '50e29251b5084365b5b1e710fda6e6a2ed9ce839ab22543d4fe965680903ffb5'


def list_bundled() -> list[dict]:
    """Describe every bundled plugin whose source directory is present."""
    plugins = []
    for entry in _entries():
        root = _plugin_root(entry)
        if root is not None:
            plugins.append(_describe(root))
    return plugins


def build_bundled(plugin_author: str, plugin_name: str) -> tuple[bytes, str]:
    """Build the ``.lbpkg`` of one bundled plugin from its in-tree source."""
    for entry in _entries():
        root = _plugin_root(entry)
        if root is None:
            continue
        metadata = _read_yaml(root / 'manifest.yaml').get('metadata') or {}
        if metadata.get('author') == plugin_author and metadata.get('name') == plugin_name:
            # The SDK resolves component paths against the working directory,
            # so build in a child process the way GitHub branch installs do.
            with TemporaryDirectory() as output:
                destination = Path(output, 'plugin.lbpkg')
                subprocess.run(
                    [sys.executable, '-I', '-m', 'langbot.pkg.plugin.github_archive', str(destination)],
                    cwd=root,
                    check=True,
                    timeout=60,
                )
                content = destination.read_bytes()
            return content, f'{plugin_author}-{plugin_name}-{metadata.get("version", "0.0.0")}.lbpkg'
    raise BundledPluginNotFound(f'{plugin_author}/{plugin_name}')
