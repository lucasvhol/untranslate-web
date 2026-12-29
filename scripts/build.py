"""Build the AdGuard filter lists and the userscript from the reviewed JavaScript sources.

    python scripts/build.py           write the generated files
    python scripts/build.py --check   fail if the generated files are out of date

Layout:
    src/        readable JavaScript sources (src/lib/ holds shared @include helpers,
                src/experimental/ the modules that are off by default)
    dist/       generated lists and userscript, the files people subscribe to
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'
OUT = ROOT / 'dist'
VERSION = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
EXPERIMENTAL_VERSION = '0.4.0'  # The experimental list has its own version.
NAME = 'Untranslate Web'
# The only place the repository is named. GitHub redirects renamed repositories,
# raw.githubusercontent.com included, but new installs should use the current name.
GITHUB_REPO = 'lucasvhol/untranslate-web'
REPO = f'https://github.com/{GITHUB_REPO}'
RAW = f'https://raw.githubusercontent.com/{GITHUB_REPO}/main'
RAW_DIST = f'{RAW}/dist'
USERSCRIPT = 'untranslate-web.user.js'
EXPERIMENTAL = 'original-language-experimental-adguard.txt'

# Subscription URLs are permanent: raw.githubusercontent.com cannot redirect and AdGuard
# ignores list-level redirect headers. Renaming or moving an output breaks every
# existing subscription unless a copy keeps being generated at the old path.

# From https://www.google.com/supported_domains. Listed explicitly because AdGuard
# does not support TLD wildcards (www.google.*) in every MV3 context.
GOOGLE_TLDS = '''
ad ae al am as at az ba be bf bg bi bj bs bt by ca cat cd cf cg ch ci cl cm cn
co.ao co.bw co.ck co.cr co.id co.il co.in co.jp co.ke co.kr co.ls co.ma co.mz
co.nz co.th co.tz co.ug co.uk co.uz co.ve co.vi co.za co.zm co.zw com com.af
com.ag com.ar com.au com.bd com.bh com.bn com.bo com.br com.bz com.co com.cu
com.cy com.do com.ec com.eg com.et com.fj com.gh com.gi com.gt com.hk com.jm
com.kh com.kw com.lb com.ly com.mm com.mt com.mx com.my com.na com.ng com.ni
com.np com.om com.pa com.pe com.pg com.ph com.pk com.pr com.py com.qa com.sa
com.sb com.sg com.sl com.sv com.tj com.tr com.tw com.ua com.uy com.vc com.vn
cv cz de dj dk dm dz ee es fi fm fr ga ge gg gl gm gr gy hn hr ht hu ie im iq
is it je jo kg ki kz la li lk lt lu lv md me mg mk ml mn mu mv mw ne nl no nr
nu pl pn ps pt ro rs ru rw sc se sh si sk sm sn so sr st td tg tl tm tn to tt
vu ws
'''.split()
GOOGLE_DOMAINS = [f'www.google.{tld}' for tld in GOOGLE_TLDS]

# Google AI Overview and AI Mode entry points, hidden only by the "no AI" variant.
# Verified on google.com.br in Dec 2026. folsrch is the async AI Overview block;
# its wrapper also holds the "AI Overview" heading. Selectors avoid Google's
# obfuscated class names where possible.
GOOGLE_AI_SELECTORS = [
    # The AI Overview wrapper as it is parsed from the first HTML chunk (verified live
    # Dec 2026: div.SLPe5b.M8OgIe[jsname=Ya7sxe] > .NmCNL > #oFNiHe). The folsrch
    # markers below arrive later, so without these the block is painted, then hidden.
    # Each needs two signals, so a reused class name alone hides nothing.
    'div.M8OgIe[jsname="Ya7sxe"]',
    'div.M8OgIe:has(> * > #oFNiHe)',
    'div[jscontroller]:has(> div[jscontroller] > div > [data-async-type="folsrch"])',
    # "People also ask": since Dec 2026 each answer is an AI Mode reply (#m-x-content)
    # loaded on click, so the section is hidden with the rest (verified live Dec 24:
    # div.MjjYud > div.A6K0A > [data-initq] > .related-question-pair).
    'div.MjjYud:has(> div > [data-initq] .related-question-pair)',
    '[data-initq]:has(.related-question-pair)',
    '[data-async-type="folsrch"]',
    '#m-x-content',
    'a[href*="udm=50"]',
    '[role="listitem"]:has(a[href*="udm=50"]):not(:has(a:not([href*="udm=50"])))',
]

@dataclass(frozen=True)
class Probe:
    """A selector a module depends on, used only by the userscript's diagnostics.

    "Copy diagnostics" in Settings reports every probe's match count and trimmed
    snippets of the matches. In debug mode (localStorage agOriginalLanguageDebug=1)
    a probe with check=True warns once when it matches nothing on a page where it
    should, which is how a site's layout change shows up before a module "fails".
    """
    name: str
    selector: str
    page: str = ''       # JS regex tested against location.pathname + location.search; '' = every page
    check: bool = True   # warn in debug mode when it matches nothing
    when: str = ''       # only check when this selector matches (the content the probe needs is there)
    context: str = ''    # diagnostics snippet of closest(context) instead of the match itself
    snippets: int = 2    # how many matches the diagnostics include


REDDIT = ['reddit.com']
LEARN = ['learn.microsoft.com']
PROXIES = ['translate.google.com', 'translate.goog']
YOUTUBE_WWW = ['www.youtube.com']
YOUTUBE_ALL = ['youtube.com', 'youtube-nocookie.com']
SOCIAL = ['x.com', 'twitter.com', 'linkedin.com', 'facebook.com',
          'instagram.com', 'threads.net', 'threads.com']
YOUTUBE_WWW_MOBILE = ['www.youtube.com', 'm.youtube.com']

# Pages where the probes apply, tested against location.pathname + location.search.
# Google Search: the result list, not Images, AI Mode or other tabs (udm=, tbm=).
GOOGLE_SERP = r'^/search\?(?!(?:.*&)?(?:udm|tbm)=)'
YOUTUBE_HOME = r'^/(?:\?|$)'
YOUTUBE_SEARCH = r'^/results\?'
YOUTUBE_WATCH = r'^/watch\?'
# Title links of the current YouTube video cards (Home, Search, related videos).
YOUTUBE_LOCKUP_TITLES = ', '.join([
    'yt-lockup-view-model a.yt-lockup-metadata-view-model__title',
    'yt-lockup-view-model a.ytLockupMetadataViewModelTitle',
    'yt-lockup-view-model a.yt-lockup-metadata-view-model-wiz__title',
])
YOUTUBE_CARD = 'yt-lockup-view-model, ytd-rich-grid-media, ytd-video-renderer, ytd-compact-video-renderer'
# Google result cards whose title has Google's "Translated by Google · See original" toggle.
GOOGLE_TOGGLE_CARDS = '.MjjYud:has(span[jsaction][role="button"]), [data-dsrp]:has(span[jsaction][role="button"])'

GOOGLE_SEARCH_PROBES = (
    Probe('Result list', '#search, #rso', GOOGLE_SERP, snippets=0),
    Probe('Result cards', '.MjjYud, [data-dsrp]', GOOGLE_SERP, when='#rso a[href] h3', snippets=1),
    Probe('Cards with a translate toggle', GOOGLE_TOGGLE_CARDS, GOOGLE_SERP, check=False, snippets=3),
    Probe('Reddit results', '.MjjYud:has(a[href*="reddit.com/r/"])', GOOGLE_SERP, check=False, snippets=1),
)
GOOGLE_NO_AI_PROBES = (
    # The folsrch content arrives later than the wrapper; with the content there but
    # no wrapper match, the CSS no longer hides the block before it is painted.
    Probe('AI Overview wrapper', 'div.M8OgIe[jsname="Ya7sxe"], div.M8OgIe:has(> * > #oFNiHe)', GOOGLE_SERP,
          when='[data-async-type="folsrch"]', snippets=1),
    Probe('AI Overview content', '[data-async-type="folsrch"], #m-x-content', GOOGLE_SERP, check=False, snippets=1),
    Probe('AI Mode links', 'a[href*="udm=50"]', GOOGLE_SERP, check=False, snippets=1),
)
YOUTUBE_TITLE_PROBES = (
    Probe('Home video titles', f'ytd-rich-grid-media a#video-title-link, {YOUTUBE_LOCKUP_TITLES}', YOUTUBE_HOME,
          when='ytd-browse a[href^="/watch?v="]', context=YOUTUBE_CARD),
    Probe('Search result titles', f'ytd-video-renderer a#video-title, {YOUTUBE_LOCKUP_TITLES}', YOUTUBE_SEARCH,
          when='ytd-search a[href^="/watch?v="]', context=YOUTUBE_CARD),
    Probe('Watch page title', '#title h1 yt-formatted-string', YOUTUBE_WATCH, when='ytd-watch-metadata'),
    Probe('Related video titles', f'ytd-compact-video-renderer a#video-title, {YOUTUBE_LOCKUP_TITLES}', YOUTUBE_WATCH,
          when='#related a[href^="/watch?v="]', context=YOUTUBE_CARD),
)
# Localized thumbnails live under i.ytimg.com/vi_lc/; after the module runs none should be left.
YOUTUBE_THUMBNAIL_PROBES = (Probe('Translated thumbnails left', 'img[src*="_lc/"]', check=False, snippets=1),)
YOUTUBE_SNIPPET_PROBES = (
    Probe('Search description snippets', 'ytd-video-renderer yt-formatted-string.metadata-snippet-text', YOUTUBE_SEARCH,
          check=False, context='ytd-video-renderer', snippets=1),
)
YOUTUBE_AUDIO_PROBES = (Probe('Player', '#movie_player', YOUTUBE_WATCH, when='ytd-watch-flexy', snippets=0),)
YOUTUBE_DETAILS_PROBES = (
    Probe('Description', '#description-inline-expander yt-attributed-string', YOUTUBE_WATCH, when='ytd-watch-metadata', snippets=1),
    Probe('Channel name', 'ytd-watch-metadata ytd-video-owner-renderer ytd-channel-name a', YOUTUBE_WATCH,
          when='ytd-watch-metadata', snippets=1),
)
LEARN_PROBES = (Probe('Machine-translation marker', 'meta[name="ms.translationtype"]', check=False, snippets=1),)
EXPERIMENTAL_SRC = SRC / 'experimental'


@dataclass(frozen=True)
class Module:
    """One feature, declared once. Every target (AdGuard lists, userscript, uBO list) is built from this.

    group decides where it ships and whether the userscript enables it by default:
      main          on by default; in the main AdGuard lists
      extra         off by default; a separate opt-in (e.g. hiding Google AI)
      optional      off by default; optional-social-originals.txt
      experimental  off by default; its own add-on list
    """
    id: str
    site: str                      # section of the userscript settings panel
    label: str                     # one line in the settings panel
    group: str
    domains: tuple[str, ...]
    source: str | Path | None = None   # JavaScript: name in src/, or a Path
    css: tuple[str, ...] = ()          # cosmetic selectors, hidden with display: none
    network: tuple[str, ...] = ()      # network rules, valid in AdGuard and uBlock Origin
    subscription: tuple[str, str, str] | None = None  # own AdGuard list: (filename, title, description)
    note: str = ''                     # comment above the rule in the experimental list
    probes: tuple[Probe, ...] = ()     # userscript diagnostics and debug-mode selector health check

    @property
    def default(self) -> bool:
        return self.group == 'main'

    def script_rule(self) -> str:
        return rule(list(self.domains), self.source)

    def cosmetic_rules(self) -> list[str]:
        return [f"{','.join(self.domains)}##{selector}" for selector in self.css]


MODULES = [
    Module('reddit-links', 'Reddit', 'Remove translation parameters (?tl=) from Reddit links', 'main', tuple(REDDIT),
           'reddit-links.js', network=('||reddit.com^$removeparam=tl',),
           subscription=('reddit.txt', 'Reddit', 'Remove Reddit translation URL parameters.')),
    Module('google-search', 'Google Search', 'Switch translated results back to the original; restore Reddit titles', 'main',
           tuple(GOOGLE_DOMAINS), 'google-search.js',
           subscription=('google-search.txt', 'Google Search', 'Restore verified organic search results; preserve AI features.'),
           probes=GOOGLE_SEARCH_PROBES),
    Module('google-proxy', 'Google Translate', 'Leave translate.goog proxy pages for the original site', 'main', tuple(PROXIES),
           'google-proxy.js',
           subscription=('google-translate.txt', 'Google Translate', 'Bypass full-page translation proxies.')),
    Module('microsoft-learn', 'Microsoft Learn', 'Open the original English page instead of machine-translated docs', 'main',
           tuple(LEARN), 'microsoft-learn.js',
           subscription=('microsoft-learn.txt', 'Microsoft Learn', 'Open the original English page instead of machine-translated docs.'),
           probes=LEARN_PROBES),
    Module('youtube-titles', 'YouTube', 'Original video titles', 'main', tuple(YOUTUBE_WWW), 'youtube-titles.js',
           subscription=('youtube-titles.txt', 'YouTube Titles', 'Prefer original video titles.'),
           probes=YOUTUBE_TITLE_PROBES),
    Module('youtube-snippets', 'YouTube', 'Original description snippets in search results', 'main', tuple(YOUTUBE_WWW),
           'youtube-snippets.js',
           subscription=('youtube-snippets.txt', 'YouTube Description Snippets', 'Prefer original description snippets in search results.'),
           probes=YOUTUBE_SNIPPET_PROBES),
    Module('youtube-audio', 'YouTube', 'Original audio track instead of AI dubbing', 'main', tuple(YOUTUBE_ALL), 'youtube-audio.js',
           subscription=('youtube-audio.txt', 'YouTube Audio', 'Prefer original audio tracks.'),
           probes=YOUTUBE_AUDIO_PROBES),
    # Was the experimental 'youtube-thumbnails' (off by default). A new id, so settings saved
    # while it was off don't keep it off now that it is a main module.
    Module('youtube-original-thumbnails', 'YouTube', 'Original thumbnails instead of translated ones', 'main',
           tuple(YOUTUBE_WWW_MOBILE), 'youtube-thumbnails.js',
           subscription=('youtube-thumbnails.txt', 'YouTube Thumbnails', 'Prefer original thumbnails.'),
           probes=YOUTUBE_THUMBNAIL_PROBES),
    Module('social-originals', 'Social sites', 'Click "Show original" on X, LinkedIn, Facebook, Instagram and Threads', 'optional',
           tuple(SOCIAL), 'social-originals.js'),
    Module('youtube-details', 'YouTube', 'Original descriptions and channel names on watch pages', 'optional', tuple(YOUTUBE_WWW),
           'youtube-details.js', probes=YOUTUBE_DETAILS_PROBES),
    # The AdGuard and uBlock lists get only the selectors; the userscript also runs
    # google-no-ai.js, which collapses the wrappers around the AI Overview.
    Module('google-no-ai', 'Google Search', 'Hide AI Overviews, AI Mode and "People also ask"', 'extra', tuple(GOOGLE_DOMAINS),
           'google-no-ai.js', css=tuple(GOOGLE_AI_SELECTORS), probes=GOOGLE_NO_AI_PROBES),
    Module('youtube-captions', 'YouTube', 'Turn off automatic caption translation', 'experimental', ('www.youtube.com',),
           EXPERIMENTAL_SRC / 'youtube-captions.js',
           note='YouTube: turn off automatic caption translation once per video (idea: YouG-o/YouTube-No-Translation).'),
    Module('google-scroll-guard', 'Google Search', 'Keep the scroll position while results switch to the original', 'experimental',
           tuple(GOOGLE_DOMAINS), EXPERIMENTAL_SRC / 'google-scroll-guard.js',
           note='Google Search: keep the scroll position while the main filter clicks "See original" (idea: lnoss/no-google-search-translation #44).'),
    Module('google-youtube-titles', 'Google Search', 'Original titles of YouTube videos in results', 'experimental',
           tuple(GOOGLE_DOMAINS), EXPERIMENTAL_SRC / 'google-youtube-titles.js',
           note='Google Search: original titles for YouTube results via oEmbed; switches itself off if blocked (idea: lnoss/no-google-search-translation).'),
]
MODULE = {module.id: module for module in MODULES}


def selector_parts(selector: str) -> list[str]:
    """Split a selector list on its top-level commas (not those inside :has() or :not())."""
    parts, depth, start = [], 0, 0
    for index, char in enumerate(selector):
        depth += {'(': 1, ')': -1}.get(char, 0)
        if char == ',' and depth == 0:
            parts.append(selector[start:index].strip())
            start = index + 1
    return [*parts, selector[start:].strip()]


def stale_probes() -> list[str]:
    """Checked probes must name selectors the module really uses, so a selector changed in
    a module cannot leave its health check testing the old one."""
    stale = []
    for module in MODULES:
        used = '\n'.join(module.css) + (expand(source_path(module.source).read_text(encoding='utf-8')) if module.source else '')
        stale += [f'{module.id}: {part}' for probe in module.probes if probe.check
                  for part in selector_parts(probe.selector) if part not in used]
    return stale
assert len(MODULE) == len(MODULES), 'Duplicate module id'
assert all(m.group in {'main', 'extra', 'optional', 'experimental'} for m in MODULES)


def expand(source: str) -> str:
    """Replace /* @include path */ markers with that file's contents (paths relative to src/)."""
    return re.sub(r'/\*\s*@include\s+(\S+)\s*\*/',
                  lambda match: (SRC / match.group(1)).read_text(encoding='utf-8'),
                  source)


def source_path(source: str | Path) -> Path:
    """A bare name is a module in src/; a Path is used as given (experimental modules)."""
    return source if isinstance(source, Path) else SRC / source


def compile_code(source: str | Path) -> str:
    """Return a source file as one line, which is what a filter rule requires."""
    source = expand(source_path(source).read_text(encoding='utf-8'))
    source = re.sub(r'/\*.*?\*/', '', source, flags=re.S)
    code = ' '.join(
        re.sub(r'\s+//.*$', '', line).strip()
        for line in source.splitlines()
        if not line.lstrip().startswith('//') and line.strip()
    )
    return code.replace('__VERSION__', VERSION)


def rule(domains: list[str], filename: str | Path) -> str:
    return f"{','.join(domains)}#%#{compile_code(filename)}"


def match_patterns(domains: list[str]) -> list[str]:
    """www. hosts match exactly; other domains also cover their subdomains."""
    return [f'*://{d}/*' if d.startswith('www.') else f'*://*.{d}/*' for d in domains]


def no_ai_rules() -> list[str]:
    return MODULE['google-no-ai'].cosmetic_rules()


def main_filter(no_ai: bool = False) -> str:
    filename = 'original-language-no-ai-adguard.txt' if no_ai else 'original-language-adguard.txt'
    title = 'Google (no AI), Reddit & YouTube' if no_ai else 'Google, Reddit & YouTube'
    ai_note = ' Hides Google AI Overviews and AI Mode buttons.' if no_ai else ' Google AI Overviews and AI Mode are left untouched.'
    ai_section = [
        '!',
        '! Google AI — hide AI Overviews, AI Mode entry points and "People also ask" (AI answers) (cosmetic only).',
        *no_ai_rules(),
    ] if no_ai else []
    return '\n'.join([
        f'! Title: {NAME} — {title}',
        '! Description: Prefer original Google results, bypass translated pages, strip Reddit tl, restore YouTube titles/thumbnails/snippets/audio (best effort).' + ai_note,
        f'! Version: {VERSION}',
        '! Expires: 3 days',
        f'! Homepage: {REPO}',
        f'! Subscription: {RAW_DIST}/{filename}',
        '! Source: https://greasyfork.org/en/scripts/570066-google-search-no-auto-translate (MIT, adapted)',
        '! Source: https://github.com/zpix1/yt-anti-translate (MIT core, adapted)',
        '! Requires a TRUSTED AdGuard custom filter and browser User Scripts permission for JavaScript rules.',
        '! All JS features are experimental and website-dependent. Reddit URL cleanup is stable.',
        '!',
        '! Reddit — strip translated language parameter from requests and in-site navigation.',
        *MODULE['reddit-links'].network,
        MODULE['reddit-links'].script_rule(),
        '!',
        '! Google Search — reveal original title/snippet blocks where present; fix translated result links.',
        MODULE['google-search'].script_rule(),
        '!',
        '! Google Translate — bypass full-page proxies unless #keep-translation is present; leave the translation editor untouched.',
        MODULE['google-proxy'].script_rule(),
        '!',
        '! Microsoft Learn — leave machine-translated docs for the original English page unless #keep-translation is present.',
        MODULE['microsoft-learn'].script_rule(),
        '!',
        '! YouTube — original title, thumbnail, description snippet and audio, experimental.',
        MODULE['youtube-titles'].script_rule(),
        MODULE['youtube-original-thumbnails'].script_rule(),
        MODULE['youtube-snippets'].script_rule(),
        MODULE['youtube-audio'].script_rule(),
        *ai_section,
    ]) + '\n'


def optional_filter() -> str:
    return '\n'.join([
        f'! Title: {NAME} — OPTIONAL Social & YouTube Details (Experimental)',
        '! Description: Best-effort click of labeled original-language buttons on social sites, and YouTube description/channel name restoration. NOT enabled in the main filter.',
        f'! Version: {VERSION}',
        '! Expires: 3 days',
        f'! Homepage: {REPO}',
        f'! Subscription: {RAW_DIST}/optional-social-originals.txt',
        '! Requires trusted JS rules. Test before keeping this filter enabled.',
        MODULE['social-originals'].script_rule(),
        MODULE['youtube-details'].script_rule(),
    ]) + '\n'


def experimental_filter() -> str:
    """An add-on list with only the experimental modules, compiled exactly like the main ones."""
    lines = [
        f'! Title: {NAME} — EXPERIMENTAL add-ons',
        '! Description: Experimental ideas from other anti-translation extensions, reimplemented. '
        f'Use together with a main {NAME} filter; nothing here duplicates it.',
        f'! Version: {EXPERIMENTAL_VERSION}',
        '! Expires: 1 day',
        f'! Homepage: {REPO}/blob/main/docs/experimental.md',
        f'! Subscription: {RAW_DIST}/{EXPERIMENTAL}',
        '! Requires a TRUSTED AdGuard custom filter for JavaScript rules.',
        '! No code was copied from the GPL/AGPL projects named below; see docs/experimental.md.',
    ]
    for module in MODULES:
        if module.group == 'experimental':
            lines += ['!', f'! {module.note}', module.script_rule()]
    return '\n'.join(lines) + '\n'


def module_filters() -> dict[str, str]:
    """Independent subscriptions; do not combine with the all-in-one list."""
    outputs = {}
    for module in MODULES:
        if not module.subscription:
            continue
        filename, title, description = module.subscription
        outputs[filename] = '\n'.join([
            f'! Title: {NAME} — {title}',
            f'! Description: {description}',
            f'! Version: {VERSION}',
            '! Expires: 3 days',
            f'! Homepage: {REPO}',
            f'! Subscription: {RAW_DIST}/{filename}',
            '! Requires a TRUSTED AdGuard custom filter for JavaScript rules.',
            '! Do not combine with the all-in-one filter.',
            '!',
            *module.network,
            module.script_rule(),
        ]) + '\n'
    outputs['google-no-ai.txt'] = '\n'.join([
        f'! Title: {NAME} — Hide Google AI',
        '! Description: Hide Google AI Overviews, AI Mode entry points and "People also ask", whose answers are AI. Cosmetic rules only.',
        f'! Version: {VERSION}',
        '! Expires: 3 days',
        f'! Homepage: {REPO}',
        f'! Subscription: {RAW_DIST}/google-no-ai.txt',
        '! Can be combined with the main filter or the individual subscriptions.',
        '! Already included in original-language-no-ai-adguard.txt.',
        '!',
        *no_ai_rules(),
    ]) + '\n'
    return outputs


UBLOCK = {False: 'ublock-origin.txt', True: 'ublock-origin-no-ai.txt'}


def ublock_filter(no_ai: bool = False) -> str:
    """uBlock Origin cannot run custom JavaScript, so this list only holds the network and
    cosmetic rules of the manifest. Pair it with the userscript for everything else."""
    modules = [m for m in MODULES if (m.group == 'main' or (no_ai and m.id == 'google-no-ai')) and (m.network or m.css)]
    rules = []
    for module in modules:
        rules += ['!', f'! {module.site}: {module.label}', *module.network, *module.cosmetic_rules()]
    assert not any('#%#' in r or '#@%#' in r for r in rules), 'AdGuard script rules do not work in uBlock Origin'
    title = 'uBlock Origin (no AI)' if no_ai else 'uBlock Origin'
    return '\n'.join([
        f'! Title: {NAME} — {title}',
        '! Description: The parts of Untranslate Web that uBlock Origin can run: Reddit ?tl= removal'
        + (' and hiding Google AI Overviews and AI Mode.' if no_ai else '.')
        + ' Install the userscript for Google, YouTube and the rest.',
        f'! Version: {VERSION}',
        '! Expires: 3 days',
        f'! Homepage: {REPO}',
        *rules,
    ]) + '\n'


USERSCRIPT_GRANTS = ['GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_xmlhttpRequest', 'GM_setClipboard']


def userscript_css(module: Module) -> str:
    """The module's cosmetic selectors as a <style> added at document-start, before the
    page is parsed, so hidden blocks are never painted.

    One rule per selector: a selector the browser does not understand (:has() in an old
    engine) drops only its own rule, not the whole list."""
    css = '\n'.join(f'{selector} {{ display: none !important; }}' for selector in module.css)
    return (f'const style = document.createElement("style"); style.textContent = {json.dumps(css)}; '
            '(document.head || document.documentElement).append(style);')


def userscript_module(module: Module, part: str) -> str:
    """One part ('css' or 'js') of a module, guarded by its sites and its saved setting.

    Each part runs in its own try block, so a module that throws (a site changed, an API
    is missing) cannot stop the modules after it."""
    condition = f'on({json.dumps(list(module.domains))}) && enabled({json.dumps(module.id)})'
    body = userscript_css(module) if part == 'css' else compile_code(module.source)
    return (f'  // {module.id} ({module.group}, {part})\n'
            f'  if ({condition}) {{ agStarted.add({json.dumps(module.id)}); '
            f'try {{ {body} }} catch (error) {{ agFailed({json.dumps(module.id)}, error); }} }}')


def userscript() -> str:
    """Every module in one script; the settings panel decides which ones run."""
    domains = list(dict.fromkeys(d for module in MODULES for d in module.domains))
    manifest = [{'id': m.id, 'site': m.site, 'label': m.label, 'group': m.group, 'enabled': m.default,
                 'domains': list(m.domains), 'probes': [asdict(probe) for probe in m.probes]} for m in MODULES]
    runtime = (SRC / 'userscript' / 'runtime.js').read_text(encoding='utf-8').replace('__VERSION__', VERSION)
    lines = [
        '// ==UserScript==',
        f'// @name         {NAME}',
        f'// @namespace    {REPO}',
        '// @author       lucasvhol',
        f'// @version      {VERSION}',
        '// @description  Stop automatic translation on Google, YouTube, Reddit, Microsoft Learn and social sites. Settings in the userscript menu.',
        f'// @homepageURL  {REPO}',
        f'// @updateURL    {RAW_DIST}/{USERSCRIPT}',
        f'// @downloadURL  {RAW_DIST}/{USERSCRIPT}',
        f'// @supportURL   {REPO}/issues',
        f'// @icon         {RAW}/assets/icon.png?v=0.11.3',
        '// @license      MIT',
        '// @run-at       document-start',
        # Several modules call page-owned APIs (YouTube's player methods on
        # #movie_player, Reddit's history.pushState), so the script must run in the
        # page world even though it uses GM_* APIs:
        #   Tampermonkey: @sandbox raw = MAIN_WORLD (falls back if CSP blocks it).
        #   Violentmonkey: @inject-into auto = page, or content where CSP blocks it.
        #   ScriptCat: injects into the page by default and ignores `auto`.
        *[f'// @grant        {grant}' for grant in USERSCRIPT_GRANTS],
        '// @connect      www.youtube.com',
        '// @inject-into  auto',
        '// @sandbox      raw',
        *[f'// @match        {pattern}' for pattern in match_patterns(domains)],
        '// ==/UserScript==',
        '',
        '// Generated by scripts/build.py. Edit src/ and the MODULES list in scripts/build.py, not this file.',
        '// Settings: open the userscript manager menu on any supported site and choose "Settings".',
        '(() => {',
        "  'use strict';",
        f'  const AG_MODULES = {json.dumps(manifest)};',
        *[f'  {line}' if line else '' for line in runtime.splitlines()],
        # Cosmetic rules first: they are what must be in place before the first paint.
        *[userscript_module(module, 'css') for module in MODULES if module.css],
        *[userscript_module(module, 'js') for module in MODULES if module.source],
        '})();',
    ]
    return '\n'.join(lines) + '\n'


def write_outputs(outputs: dict[Path, str], check: bool) -> int:
    """Write the files, or with check=True report any that differ from what is on disk."""
    stale = []
    for target, content in outputs.items():
        # Bytes, not text mode: Windows would otherwise write CRLF line endings.
        data = content.encode('utf-8')
        name = target.relative_to(ROOT).as_posix()
        if check:
            if not target.exists() or target.read_bytes() != data:
                stale.append(name)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            print(f'{name}: {len(data):,} bytes')
    if stale:
        print('Out of date, run python scripts/build.py: ' + ', '.join(stale), file=sys.stderr)
        return 1
    return 0


def unexpected_files(directory: Path, expected: set[Path]) -> list[str]:
    """Leftovers of a renamed or removed output, which would otherwise keep being served."""
    return sorted(p.relative_to(ROOT).as_posix() for p in directory.iterdir()
                  if p.is_file() and p not in expected)


def build_outputs() -> dict[Path, str]:
    filters = {
        'original-language-adguard.txt': main_filter(),
        'original-language-no-ai-adguard.txt': main_filter(no_ai=True),
        'optional-social-originals.txt': optional_filter(),
        USERSCRIPT: userscript(),
        UBLOCK[False]: ublock_filter(),
        UBLOCK[True]: ublock_filter(no_ai=True),
        EXPERIMENTAL: experimental_filter(),
        **module_filters(),
    }
    return {OUT / name: content for name, content in filters.items()}


def main() -> int:
    check = '--check' in sys.argv[1:]
    stale = stale_probes()
    if stale:
        print('Probe selectors not used by their module, update the probes in build.py: ' + '; '.join(stale), file=sys.stderr)
        return 1
    outputs = build_outputs()
    status = write_outputs(outputs, check)
    extra = unexpected_files(OUT, set(outputs))
    if extra:
        print('Not produced by build.py, delete or add to it: ' + ', '.join(extra), file=sys.stderr)
        status = 1
    if check and not status:
        print('Generated files are up to date.')
    return status


if __name__ == '__main__':
    sys.exit(main())
