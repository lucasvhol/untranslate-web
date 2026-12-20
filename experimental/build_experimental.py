"""Build the experimental add-on filter. Does not touch the main filters.

    python experimental/build_experimental.py           write the filter
    python experimental/build_experimental.py --check   fail if it is out of date

Reuses build.py's compiler and domain lists read-only, so the experimental rules
are compiled exactly like the main ones. Sources live in experimental/src/ and are declared in build.MODULES;
the list is written to experimental/filters/.
"""
from pathlib import Path
import sys

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
sys.dont_write_bytecode = True  # Keep the repository free of __pycache__.

import build  # noqa: E402  (needs the repository root on sys.path)

VERSION = '0.4.0'
FILENAME = 'original-language-experimental-adguard.txt'
OUT = HERE / 'filters'
# Modules are declared in build.py's MODULES manifest with group='experimental'.
MODULES = [module for module in build.MODULES if module.group == 'experimental']


def experimental_filter() -> str:
    lines = [
        f'! Title: {build.NAME} — EXPERIMENTAL add-ons',
        '! Description: Experimental ideas from other anti-translation extensions, reimplemented. '
        f'Use together with a main {build.NAME} filter; nothing here duplicates it.',
        f'! Version: {VERSION}',
        '! Expires: 1 day',
        f'! Homepage: {build.REPO}/tree/main/experimental',
        f'! Subscription: {build.RAW}/experimental/filters/{FILENAME}',
        '! Requires a TRUSTED AdGuard custom filter for JavaScript rules.',
        '! No code was copied from the GPL/AGPL projects named below; see experimental/README.md.',
    ]
    for module in MODULES:
        lines += ['!', f'! {module.note}', module.script_rule()]
    return '\n'.join(lines) + '\n'


def main() -> int:
    check = '--check' in sys.argv[1:]
    content = experimental_filter()
    outputs = {OUT / FILENAME: content}
    status = build.write_outputs(outputs, check, 'python experimental/build_experimental.py')
    if check and not status:
        print('Experimental filter is up to date.')
    return status


if __name__ == '__main__':
    sys.exit(main())
