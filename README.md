<div align="center">

<img src="assets/untranslate-robot-purple.png" alt="Untranslate Web" width="112" height="112">

# Untranslate Web

**Experience the web in its original language.**

Restore original titles, text and audio across supported websites without disabling your ability to translate content manually.

[![Tests](https://github.com/lucasvhol/untranslate-web/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/lucasvhol/untranslate-web/actions/workflows/test.yml)
[![Version](https://img.shields.io/github/package-json/v/lucasvhol/untranslate-web?label=version&color=4338ca)](package.json)
[![License: MIT](https://img.shields.io/github/license/lucasvhol/untranslate-web?color=14b8a6)](LICENSE)

[![AdGuard](https://img.shields.io/badge/AdGuard-filters-68bc71)](#adguard)
[![Userscripts](https://img.shields.io/badge/Userscripts-MV2%20%26%20MV3-f7b500)](#userscripts)
[![uBlock Origin](https://img.shields.io/badge/uBlock%20Origin-filters-800000)](#ublock-origin)

[Get started](#get-started) · [Features](#features) · [Subscription catalog](#subscription-catalog) · [Experimental](#experimental) · [Compatibility](#compatibility) · [FAQ](#faq) · [Contributing](#contributing)

</div>

## Overview

Untranslate Web reduces unwanted automatic translations on Google Search, YouTube, Reddit, Microsoft Learn and Google Translate proxies. Optional modules extend this behavior to social networks and additional YouTube metadata.

It does not translate content itself. It restores original content where the site or its own endpoints make it available, preserving manual translation controls wherever possible.

- **Original search results:** reveal Google's original title and snippet pairs and clean translated Reddit links.
- **Original YouTube experience:** prefer original video titles and audio tracks rather than machine-translated titles and AI dubbing.
- **Clean navigation:** remove Reddit translation parameters and leave machine-translated documentation or proxy pages.
- **Modular configuration:** enable individual features through the userscript settings panel or separate AdGuard subscriptions.
- **Opt-in extras:** hide Google AI features, restore social posts and additional metadata, or try experimental modules.
- **Open-source and reproducible:** shared module manifest, generated distributions and automated tests.

> [!NOTE]
> Formerly **Original Language for AdGuard** (`adguard-original-language`). Existing published filenames are retained for compatibility. New installations should use the links below.

## Get started

| Method | Recommended for | Coverage | Install |
| :--- | :--- | :--- | :--- |
| [Userscripts](#userscripts) | Most users, including Chrome, Edge, Brave and Firefox | All modules, including optional and experimental ones | [**Install userscript**](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/original-language.user.js) |
| [AdGuard](#adguard) | Users with support for trusted JavaScript rules | Main features, with separate add-ons | [Choose a list](#subscription-catalog) |
| [uBlock Origin](#ublock-origin) | Users who prefer network and cosmetic filters | Reddit URL cleanup and optional Google AI hiding | [Choose a list](#ublock-origin-lists) |

> [!IMPORTANT]
> Choose either the userscript or AdGuard for overlapping JavaScript features. Do not combine an all-in-one AdGuard list with its individual components. The limited uBlock Origin lists can complement the userscript; disable overlapping modules if you want to avoid duplicate processing.

### Userscripts

The recommended distribution is one script with a built-in settings panel.

1. Install a manager from the [compatibility matrix](#compatibility).
2. Open [**original-language.user.js**](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/original-language.user.js), review the permissions and confirm the installation.
3. On Chromium, enable **Allow user scripts** in the manager's extension details where required. Older Chromium versions may require Developer mode instead.
4. Open a supported website. The manager checks for updates using the script's update metadata.

#### Settings

Open the userscript manager's toolbar menu on a supported site and select **Settings** under Untranslate Web.

| Group | Default | Purpose |
| :--- | :---: | :--- |
| Main | On | Core translation restoration |
| Extra | Off | Hide Google AI Overviews and AI Mode |
| Optional | Off | Social original posts and YouTube descriptions/channel names |
| Experimental | Off | Additional restoration and usability fixes |

Use **Defaults** to reset the switches and **Save and reload** to apply changes. Settings are shared across sites via `GM_getValue` and `GM_setValue` and survive script updates. Legacy per-site overrides are still read until the settings panel is saved. **Copy diagnostics** copies a report for bug reports; see [debugging](#faq).

<details>
<summary><b>Injection mode and permissions</b></summary>

The script needs both GM APIs and access to page-owned JavaScript for YouTube player methods and Reddit history hooks.

- Tampermonkey: `@sandbox raw` requests the page world.
- Violentmonkey: `@inject-into auto` allows page-world injection or a content-world fallback.
- ScriptCat: the script relies on its default page injection behavior.

Do not force content-world injection. If Content Security Policy or a manager prevents page-world access, YouTube audio, optional metadata, experimental captions, miniplayer titles and Reddit in-app navigation may be limited. A userscript cannot intercept the initial network request, so externally opened translated Reddit URLs may load once before being corrected.

</details>

### AdGuard

1. Install a compatible [AdGuard product](https://adguard.com/).
2. Choose a main list or individual modules in the [subscription catalog](#subscription-catalog).
3. Click **Subscribe**. If the subscription dialog does not open, copy the **Raw** link into **Settings → Filters → Custom filters → Add custom filter**.
4. Enable **Trusted** for JavaScript rules, save and reload open tabs.

For Chromium Manifest V3, enable the browser's User Scripts API permission where required. In Chrome 138+, open `chrome://extensions` → AdGuard **Details** → **Allow user scripts**. See [AdGuard's User Scripts API guide](https://adguard.com/kb/adguard-browser-extension/user-scripts-api/) for other versions and browsers.

Without trusted JavaScript support, the restoration modules cannot execute; ordinary network and cosmetic rules may still work.

### uBlock Origin

The published uBlock Origin lists contain only compatible network and cosmetic rules, not the AdGuard-specific `#%#` JavaScript rules. They do not require custom scriptlet resources.

1. Open **uBlock Origin → Dashboard → Filter lists → Import**.
2. Select a list in the [uBlock Origin catalog](#ublock-origin-lists) using **Subscribe** or its **Raw** URL.
3. Click **Apply changes**.
4. For Google Search, YouTube and the remaining restoration features, install the userscript too.

When combining the two, uBO can strip Reddit's translation parameter before the request, while the userscript handles page-level behavior. If you enable the No AI list, leave the equivalent userscript setting off to avoid duplicate cosmetic rules.

## Features

| Site / module | Behavior | Userscript | AdGuard | uBO |
| :--- | :--- | :---: | :---: | :---: |
| Google Search | Restore verified original result titles and snippets via Google's own controls | Yes | Yes | — |
| Reddit in Google Search | Reconstruct original titles (and sitelinks below them) from thread URL slugs; translated title remains in a tooltip | Yes | Yes | — |
| Google Translate | Redirect full-page translated proxies to their original sites; preserve the translation editor | Yes | Yes | — |
| Microsoft Learn | Redirect machine-translated documentation to English (`en-us`); keep human translations | Yes | Yes | — |
| Reddit | Remove `tl` translation parameters from links and page navigation | Yes | Yes | Network only |
| YouTube titles | Restore original titles on feeds, search, watch pages, Shorts, end screens and miniplayer | Yes | Yes | — |
| YouTube thumbnails | Replace AI-translated thumbnails with the uploader's original, before paint | Yes | Yes | — |
| YouTube description snippets | Restore the original description snippet under search results (YouTube's own player data, anonymous requests) | Yes | Yes | — |
| YouTube audio | Prefer original audio tracks, including on supported Shorts players | Yes | Yes | — |
| Google AI | Hide AI Overviews, AI Mode entry points and "People also ask" (its answers are AI) | Opt-in | No AI list | No AI list |
| YouTube details | Restore original descriptions and channel names on watch pages | Opt-in | Optional list | — |
| Social originals | Click known “Show original” controls on X, LinkedIn, Facebook, Instagram and Threads | Opt-in | Optional list | — |
| Experimental modules | Untranslated captions, Google scroll guard and YouTube results in Google | Opt-in | Experimental list | — |

Support indicates that the feature is included in the distribution, not that every live page or browser configuration has been verified. Website-specific restoration is best-effort.

## Subscription catalog

### Main AdGuard lists

Select **one** main list. The translation features are identical; the No AI edition additionally hides Google's AI entry points.

| Edition | Google AI | Installation |
| :--- | :--- | :--- |
| Standard | Unchanged | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Foriginal-language-adguard.txt&title=Untranslate%20Web%20-%20Standard) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/original-language-adguard.txt) |
| No AI | Hidden | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Foriginal-language-no-ai-adguard.txt&title=Untranslate%20Web%20-%20No%20AI) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/original-language-no-ai-adguard.txt) |

### Individual AdGuard modules

Use these instead of a main list to select individual features.

| Module | Purpose | Installation |
| :--- | :--- | :--- |
| Google Search | Restore original results and reconstruct translated Reddit titles | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fgoogle-search.txt&title=Untranslate%20Web%20-%20Google%20Search) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/google-search.txt) |
| Google Translate | Leave full-page translation proxies | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fgoogle-translate.txt&title=Untranslate%20Web%20-%20Google%20Translate) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/google-translate.txt) |
| Microsoft Learn | Redirect machine-translated documentation to en-us | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fmicrosoft-learn.txt&title=Untranslate%20Web%20-%20Microsoft%20Learn) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/microsoft-learn.txt) |
| Reddit | Remove translation parameters and clean links | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Freddit.txt&title=Untranslate%20Web%20-%20Reddit) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/reddit.txt) |
| YouTube titles | Restore original video titles | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fyoutube-titles.txt&title=Untranslate%20Web%20-%20YouTube%20titles) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/youtube-titles.txt) |
| YouTube thumbnails | Prefer original thumbnails | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fyoutube-thumbnails.txt&title=Untranslate%20Web%20-%20YouTube%20thumbnails) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/youtube-thumbnails.txt) |
| YouTube description snippets | Prefer original description snippets in search | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fyoutube-snippets.txt&title=Untranslate%20Web%20-%20YouTube%20snippets) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/youtube-snippets.txt) |
| YouTube audio | Prefer original audio tracks | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fyoutube-audio.txt&title=Untranslate%20Web%20-%20YouTube%20audio) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/youtube-audio.txt) |
| Hide Google AI | Hide AI Overviews, AI Mode entry points and "People also ask" | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fgoogle-no-ai.txt&title=Untranslate%20Web%20-%20Hide%20Google%20AI) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/google-no-ai.txt) |

The Hide Google AI module is cosmetic only and does not need Trusted. It can supplement the Standard list or individual modules, but is already included in the No AI edition.

### Optional add-ons

These lists supplement a main list or the relevant individual modules. They are not required for userscript users: the same features are included in its settings panel.

| Add-on | Coverage | Installation |
| :--- | :--- | :--- |
| Social & YouTube details | Original social posts, descriptions and channel names | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Foptional-social-originals.txt&title=Untranslate%20Web%20-%20Optional%20Social%20and%20YouTube%20Details) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/optional-social-originals.txt) |
| Experimental | Additional YouTube and Google Search restoration | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Fexperimental%2Ffilters%2Foriginal-language-experimental-adguard.txt&title=Untranslate%20Web%20-%20Experimental) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/experimental/filters/original-language-experimental-adguard.txt) |

Both add-ons require trusted JavaScript support. Disable them first if a site starts behaving unexpectedly.

### uBlock Origin lists

| Edition | Coverage | Installation |
| :--- | :--- | :--- |
| Standard | Reddit `$removeparam=tl` | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fublock-origin.txt&title=Untranslate%20Web%20-%20uBlock%20Origin) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/ublock-origin.txt) |
| No AI | Reddit URL cleanup + Google AI hiding | [Subscribe](https://subscribe.adblockplus.org/?location=https%3A%2F%2Fraw.githubusercontent.com%2Flucasvhol%2Funtranslate-web%2Fmain%2Ffilters%2Fublock-origin-no-ai.txt&title=Untranslate%20Web%20-%20uBlock%20Origin%20No%20AI) · [Raw](https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/filters/ublock-origin-no-ai.txt) |

Choose one. Unlike [Reroute Web](https://github.com/lucasvhol/reroute-web), this project's uBO distribution does not include a custom redirect scriptlet.

## Experimental

> [!WARNING]
> These modules are opt-in and have not all been validated against live websites. They may break when Google or YouTube updates its interface.

| Module | Scope | Behavior |
| :--- | :--- | :--- |
| Caption translation | Desktop YouTube | Remove automatic caption translation once per video without turning captions on or off |
| Scroll guard | Google Search | Preserve scroll position when the main module reveals original results |
| YouTube result titles | Google Search | Retrieve original video titles from YouTube oEmbed; preserve Google's title as a tooltip |

**Userscripts:** enable the desired modules in Settings.  
**AdGuard:** add the experimental subscription from the [optional add-ons](#optional-add-ons) catalog.

The Google YouTube title module is more reliable with a userscript manager's cross-origin `GM_xmlhttpRequest` API. AdGuard's page-context request depends on YouTube's CORS response; if it is blocked, the module disables itself for the current tab.

See the [experimental module documentation](experimental/README.md#modules) for implementation details, tests and research attribution.

## Compatibility

### Userscript managers

| Manager | Chromium (Chrome / Edge / Brave) | Firefox | Notes |
| :--- | :---: | :---: | :--- |
| [Tampermonkey](https://www.tampermonkey.net/) | MV3 | Available | Also available for Safari; page-world access required for some modules |
| [Violentmonkey](https://violentmonkey.github.io/get-it/) | **MV3** | MV2 | Official Chromium MV3 distribution; legacy MV2 builds where supported |
| [ScriptCat](https://docs.scriptcat.org/en/docs/use/use/) | **MV3** | MV2 stable / MV3 beta | Compatible GM APIs and expected page injection |
| [Greasemonkey](https://www.greasespot.net/) 4+ | — | Limited / not recommended | No full compatibility with the legacy GM API and page-world requirements |

The userscript declares `GM_getValue`, `GM_setValue`, `GM_registerMenuCommand`, `GM_xmlhttpRequest` and `@connect www.youtube.com`. See [ScriptCat's API documentation](https://docs.scriptcat.org/en/docs/dev/api/) for its supported APIs. Manager availability and expected API compatibility are not a completed live-browser test matrix.

### Content blockers

| Product | Support | Notes |
| :--- | :--- | :--- |
| AdGuard Browser Extension (MV2 / MV3) | Conditional | Requires trusted JavaScript rules and browser permissions for full functionality |
| AdGuard for Windows / macOS / Android | Conditional | Depends on the product's filtering and trusted JavaScript capabilities |
| AdGuard for iOS / Safari | Limited / not verified | Do not assume arbitrary custom JavaScript support; use a compatible userscript manager where available |
| Full uBlock Origin | Partial | Published lists provide Reddit URL cleanup and optional Google AI hiding |
| uBlock Origin Lite | Not supported by this distribution | Use the userscript instead |
| Brave Shields and other blockers | Not supported by this distribution | Use the userscript instead |
| AdGuard DNS / AdGuard Home | Not supported | DNS filtering cannot restore webpage content |

Manifest V3 is not itself a reason a userscript manager is incompatible. The decisive factors are the granted APIs, site permissions and execution context.

## How it works

The module manifest in [build.py](build.py) defines the domains, sources, grouping and enabled-by-default state for each feature. All published outputs are generated from that manifest and the corresponding JavaScript sources.

```mermaid
flowchart TD
    A["Module manifest in build.py"] --> B["Shared build pipeline"]
    S["JavaScript sources and helpers"] --> B
    X["Experimental modules"] --> B
    B --> C["AdGuard lists"]
    B --> D["All-in-one userscript"]
    B --> E["uBlock Origin lists"]
    C --> F["Network, cosmetic and trusted JS rules"]
    D --> G["Page runtime and settings"]
    E --> H["Network and cosmetic rules only"]
```

### Restoration strategies

| Strategy | Example |
| :--- | :--- |
| URL cleanup | Strip Reddit's `tl` parameter |
| Content restoration | Reveal Google's original result pairs or request YouTube oEmbed metadata |
| Player integration | Select YouTube's original audio track through its player API |
| Redirects | Open the original site instead of a translation proxy |
| Cosmetic rules | Hide Google AI entry points when enabled. The userscript adds them before the page is parsed and also collapses the empty wrappers around the AI Overview |

### Keeping a translated page

To deliberately open a machine-translated Microsoft Learn page or Google Translate proxy, append `#keep-translation` to its URL. The corresponding module remembers the opt-out for the current tab using session storage.

Browser-level translation is separate from this project. Configure it in the browser's language settings (for Chrome: `chrome://settings/languages`).

## Privacy and limitations

Untranslate Web is not a universal translation blocker. If the original text is unavailable to the browser or a supported endpoint, it cannot reliably reconstruct it.

- **Privacy:** the modules run locally. YouTube title retrieval contacts YouTube's own oEmbed endpoint with the relevant video identifier. Settings and title caches are stored locally by the manager or browser; there is no separate project-operated backend.
- **Google Search:** only recognized result layouts and verified original/translated pairs are restored. AI and knowledge-panel content are not treated as ordinary results.
- **Reddit search results:** reconstructed titles are lowercase, lack punctuation, and may be truncated because they are derived from thread slugs. Translated snippets remain translated. Some URLs cannot be reconstructed.
- **YouTube:** unseen video titles may briefly appear translated while metadata loads. Original titles are cached for up to seven days. Some videos have no usable oEmbed result or identifiable original audio track.
- **YouTube coverage:** standard title restoration targets desktop YouTube; original thumbnails cover desktop and mobile YouTube; automatic captions have a separate experimental control. Chapters and full mobile-site parity are not provided. Optional descriptions preserve links and timestamps but may flatten hashtags and mentions.
- **Social sites:** original-post restoration depends on known button labels and can break when site layouts or languages change.
- **Reddit account settings:** the project cleans URLs but does not change account language preferences.
- **Google Maps:** no dedicated module; desktop Maps already offers manual review translation controls.
- **Testing:** jsdom tests validate simulated behavior, not live website internals or every extension/browser configuration.

For deeper YouTube-specific controls, see [YouTube Anti Translate](https://github.com/zpix1/yt-anti-translate).

## FAQ

<details>
<summary><b>Nothing is restored. What should I check?</b></summary>

Confirm that the relevant module is enabled, the page is supported, and overlapping subscriptions are disabled. In AdGuard, check Trusted and JavaScript permissions. In your userscript manager, check site access, Allow user scripts where required, and the execution context. Reload the page afterward.

</details>

<details>
<summary><b>YouTube briefly displays a translated title.</b></summary>

YouTube may send a translated title before its original is available. The script retrieves original titles using oEmbed and remembers them locally. Previously cached originals can be restored earlier on later visits. To clear the cache, run `localStorage.removeItem('agOriginalTitles')` in the console on youtube.com.

</details>

<details>
<summary><b>Can I keep Google AI features?</b></summary>

Yes. The Standard lists leave them alone, and the userscript's Hide Google AI switch is off by default. Use the No AI edition or enable the switch only if you want those features hidden.

</details>

<details>
<summary><b>Can I manually translate content?</b></summary>

The restoration modules aim to preserve manual translation controls. For translated proxies and machine-translated Microsoft Learn pages, use [#keep-translation](#keeping-a-translated-page). If a module interferes with manual translation on another site, disable that module in Settings or temporarily disable the relevant filter.

</details>

<details>
<summary><b>A site behaves unexpectedly. How do I debug it?</b></summary>

Disable experimental modules and optional add-ons first.

**Userscript:** open **Settings** on the affected page and click **Copy diagnostics**. It copies a plain-text report with the version, which modules ran or failed, the page URL with query values blanked (language switches such as `hl` and `tl` are kept), a match count for each selector the modules depend on and trimmed HTML snippets of the elements they work on. Images, inline styles (except `display`), labels and account controls are left out and the size is capped. The report is also shown in the panel: it contains text from the page, such as result titles, so read it before sharing it.

To enable diagnostic output, open the site's developer console and run:

```js
localStorage.setItem('agOriginalLanguageDebug', '1')
```

Reload, enable the Verbose log level and look for lines beginning with `[Untranslate Web]`. With the userscript, debug mode also runs a **selector health check** a few seconds after each page load (and after each YouTube navigation): when a module's selectors match nothing on a page where they should, for example result cards on a Google results page, it logs one warning per selector. That usually means the site changed its layout. Disable diagnostics afterward:

```js
localStorage.removeItem('agOriginalLanguageDebug')
```

[Report an issue](https://github.com/lucasvhol/untranslate-web/issues/new) with the site, affected module and relevant logs. Remove personal information before sharing logs.

</details>

<details>
<summary><b>How do I uninstall it?</b></summary>

Remove the script from your userscript manager or remove the subscriptions from AdGuard's Custom filters or uBlock Origin's Filter lists. Reload affected pages.

</details>

## Development

Requirements: Python 3.11 and Node.js 22 (the versions used in CI), plus npm.

```bash
git clone https://github.com/lucasvhol/untranslate-web.git
cd untranslate-web
npm ci

# Generate the main and experimental distributions
python build.py
python experimental/build_experimental.py

# Run the main and experimental tests
npm test
node experimental/tests/experimental.cjs

# Verify generated files are up to date
python build.py --check
python experimental/build_experimental.py --check
```

CI runs the main and experimental suites in separate jobs. An experimental test failure is reported independently from the main-filter tests.

| Path | Purpose |
| :--- | :--- |
| [build.py](build.py) | Module manifest, domain lists, version and main generation pipeline |
| [src/](src/) | Readable feature modules |
| [src/lib/](src/lib/) | Shared helpers expanded through `@include` directives |
| [src/userscript/](src/userscript/) | Settings panel, settings storage and cross-origin request helper |
| [filters/](filters/) | Generated AdGuard and uBO lists and the userscript |
| [tests/](tests/) | Main jsdom tests |
| [experimental/src/](experimental/src/) | Experimental modules |
| [experimental/build_experimental.py](experimental/build_experimental.py) | Experimental add-on generator |
| [experimental/filters/](experimental/filters/) | Generated experimental filter |
| [experimental/tests/](experimental/tests/) | Experimental jsdom tests |
| [assets/](assets/) | Project artwork |

> [!IMPORTANT]
> Edit source modules and the manifest, not generated output. Subscription paths and userscript update URLs are public interfaces: do not rename them without preserving a generated compatibility copy.

## Contributing

Bug reports, module improvements and new site suggestions are welcome.

1. Check [existing issues](https://github.com/lucasvhol/untranslate-web/issues) and the relevant source module.
2. Implement changes in `src/` or `experimental/src/`. Register new features in the `MODULES` manifest with the correct domains and group (`main`, `extra`, `optional`, or `experimental`).
3. Regenerate outputs and add regression tests.
4. When changing versions, keep `VERSION` in `build.py`, `package.json` and the package lock version synchronized. Update the separate experimental version when applicable.
5. Run the checks above, test behavior in a real browser when possible and submit a [pull request](https://github.com/lucasvhol/untranslate-web/pulls).

For bug reports, include the browser and version, manager or blocker and version, enabled modules, sample URL, original language, observed behavior and expected behavior.

## Credits

Built on research and techniques from these open-source projects:

- [YouTube Anti Translate](https://github.com/zpix1/yt-anti-translate): YouTube original metadata and audio restoration.
- [Google Search: No Auto-Translate](https://greasyfork.org/en/scripts/570066-google-search-no-auto-translate/code): Google Search result restoration.
- [No Google Search Translation](https://github.com/lnoss/no-google-search-translation): additional Google Search research.
- [redditUntranslate](https://github.com/SeidSmatti/redditUntranslate): Reddit translation behavior.
- [AdGuard documentation](https://adguard.com/kb/general/ad-filtering/create-own-filters/): filter syntax and capabilities.

See [NOTICE.md](NOTICE.md) for full attribution and licensing.

## License

[MIT](LICENSE) © 2026 lucasvhol
