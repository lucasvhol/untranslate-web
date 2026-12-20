# Experimental add-on filter

An **add-on** list that you subscribe to *next to* one of the main Untranslate Web AdGuard filters. It doesn't replace any of them, and the main AdGuard lists don't include these modules.

**Userscript users don't need this list.** The userscript already contains every module below, switched off by default. Turn them on one by one in the userscript's **Settings** panel.

```
https://raw.githubusercontent.com/lucasvhol/untranslate-web/main/experimental/filters/original-language-experimental-adguard.txt
```

Add it as a **trusted** custom filter in AdGuard, the same way as the main list. Every module is untested on live sites. If something breaks, disable this list first.

If you subscribed to `experimental/original-language-experimental-adguard.txt` (without `filters/`), it no longer updates. Add the URL above and remove the old one.

## Modules

| Module (`src/`) | Sites | What it does | Idea from |
|---|---|---|---|
| `youtube-captions.js` | www.youtube.com | When captions come up **auto-translated** (the active track has `translationLanguage`), it shows the same track untranslated. It never turns captions on or off, and it only checks once per video, so if you pick auto-translate again yourself, that choice stays. | YouTube-No-Translation |
| `google-scroll-guard.js` | Google Search | When the main filter clicks "Ver original" (a programmatic click, so `isTrusted === false`), it holds the scroll position until the layout settles (at most 2 s). Your own clicks, wheel, touch and keys are never blocked, and the back-button scroll restore is not affected. | no-google-search-translation (#44) |
| `google-youtube-titles.js` | Google Search | YouTube results in Google show the original title from YouTube's oEmbed. Google's title is kept as a tooltip, and truncated titles are left alone. **This may not work in AdGuard at all.** See below. | no-google-search-translation |

To get debug output, run `localStorage.setItem('agOriginalLanguageDebug', '1')` on the site.

### Known risk: oEmbed from google.com

lnoss calls oEmbed from the extension background, which has a host permission. A filter runs inside google.com, so the request only succeeds if `www.youtube.com/oembed` sends CORS headers. I couldn't verify this from here. When the request is blocked, the module turns itself off for the tab (`sessionStorage.agExperimentalOembedBlocked`) after one failed request. The userscript works around this: it makes the request with `GM_xmlhttpRequest`, which has no CORS limit, and a failed lookup there never switches the module off.

## Build and test

```
python experimental/build_experimental.py           # writes filters/*.txt
python experimental/build_experimental.py --check
node experimental/tests/experimental.cjs            # jsdom behaviour tests
```

The modules are declared in the `MODULES` manifest in `build.py` with `group='experimental'`. This build takes them from there and compiles them with the same `rule()` compiler as the main lists; `build.py` also puts them in the userscript, off by default. CI runs both checks in a separate `experimental` job, so a failure there never marks the main filters red.

## Review of the three projects

### Licenses

| Project | License | What that means here |
|---|---|---|
| [YouG-o/YouTube-No-Translation](https://github.com/YouG-o/YouTube-No-Translation) | **AGPL-3.0** | No code copied. Only ideas and facts (URL patterns, public player API calls) were used. |
| [SeidSmatti/redditUntranslate](https://github.com/SeidSmatti/redditUntranslate) | **GPL-3.0** | Same. |
| [lnoss/no-google-search-translation](https://github.com/lnoss/no-google-search-translation) | **GPL-3.0** | Same. |

This repository is MIT. Copying code from any of the three would make the result GPL/AGPL, so every module here is a clean reimplementation, written from what the feature does rather than how their code does it.

### What was borrowed, and what was not

**YouTube-No-Translation** (the largest of the three: titles, audio, descriptions, channel names, chapters, notifications, thumbnails and subtitles, using oEmbed, the InnerTube `/youtubei/v1/player` endpoint or an optional Data API key)
- Borrowed: translated-thumbnail detection and replacement, and caption control through `getOption`/`setOption('captions', …)`.
- Already in the main filter: titles (oEmbed), original thumbnails (moved from this list in 0.10.0), original audio track, description and channel name (optional module).
- Candidates for later:
  - InnerTube `/youtubei/v1/player` as a title fallback when oEmbed returns 401/404 (videos with embedding off or age limits). This needs a change to `youtube-titles.js`, so it was left out for now.
  - Notification popup titles (`.ytd-notification-renderer .message`).
  - Search-result description snippets, via InnerTube `shortDescription`.
- Skipped:
  - Their subtitle mode that *forces* captions to a language or disables them. It goes beyond "avoid auto-translation" and would override your own caption choices.
  - Their "replace the whole notification text" approach, because it drops the "X uploaded:" prefix.

**redditUntranslate**
- Nothing new to take. Its ad-block list is the same `$removeparam=tl` rule we already have. Its Google feature appends `-inurl:?tl=` to the search, and you tested that it breaks Google results, so it stays out. Its uBlacklist list hides `?tl=` results, but we already rewrite those.

**no-google-search-translation**
- Borrowed: the scroll-jump fix and the YouTube titles in Google results.
- Already in the main filter: the "See original" toggle click (same `span[jsaction][role=button]`), `tl` stripping on Reddit result links, and the translate-proxy redirect.
- Skipped:
  - Its `u=` query fallback, because current links already point at the original.
  - Its Firefox `loadReplace`. Our `location.replace` already keeps the proxy page out of history.
  - The knowledge-panel selectors (`#rhs .xGj8Mb`, `.qXbDwb`). The main filter deliberately leaves `#rhs` alone. They could be tried later as another experiment.

## Would this port to a userscript?

Yes, with no rewrite. Each module is a self-contained IIFE using only DOM and page APIs, which is the same shape the main `build.py` already wraps into `original-language.user.js`.

- `youtube-captions.js` needs the page world (player methods). That is the same need as `youtube-audio.js`, so `@inject-into auto` / `@grant none` apply.
- `google-youtube-titles.js` would work **better** as a userscript. With `@grant GM_xmlhttpRequest` and `@connect www.youtube.com` it gets around CORS, which an AdGuard rule can't. That `@grant` turns on the manager's sandbox, so the module would need its own script, or a page-world bridge.

A separate userscript repo would need a userscript section in `build_experimental.py`, with `@match` rules from `build.match_patterns()`. That's about 30 lines.
