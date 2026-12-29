/* EXPERIMENTAL: turn off YouTube's automatic caption translation.
   Idea from YouG-o/YouTube-No-Translation (AGPL-3.0), which drives captions with
   the player's getOption/setOption('captions', 'track') API. This is an
   independent, narrower implementation; no code was copied.
   Only one thing is changed: when captions come up auto-translated
   (the active track has a translationLanguage), the same caption track is shown
   without the translation. Captions are never switched on or off, and this
   happens once per video, so choosing "Auto-translate" yourself afterwards sticks. */
(() => {
  'use strict';
  if (window.__agExperimentalCaptionsInstalled) return;
  window.__agExperimentalCaptionsInstalled = true;
  /* @include lib/debug.js */

  const attempts = 12;
  const retryMs = 750;
  const handled = new Set(); // Video ids already checked on this page.
  let timer = null;

  const findPlayer = () => {
    const ids = location.pathname.startsWith('/shorts') ? ['shorts-player', 'movie_player'] : ['movie_player'];
    for (const id of ids) {
      const player = document.getElementById(id);
      if (player && typeof player.getOption === 'function' && typeof player.setOption === 'function' &&
        typeof player.getVideoData === 'function') return player;
    }
    return null;
  };
  const sameTrack = (a, b) => a.languageCode === b.languageCode && (a.kind || '') === (b.kind || '') &&
    (!a.vssId || !b.vssId || a.vssId === b.vssId);

  const check = left => {
    timer = null;
    const player = findPlayer();
    const videoId = player?.getVideoData()?.video_id;
    if (!videoId || handled.has(videoId)) return;
    let track;
    try { track = player.getOption('captions', 'track'); } catch (_) { track = null; }
    // Captions load after the video: keep looking for a short while.
    if (!track || !track.languageCode) {
      if (left > 0) timer = setTimeout(() => check(left - 1), retryMs);
      else handled.add(videoId);
      return;
    }
    handled.add(videoId);
    if (!track.translationLanguage) return;
    let replacement = null;
    try {
      const list = player.getOption('captions', 'tracklist') || [];
      replacement = list.find(candidate => sameTrack(candidate, track) && !candidate.translationLanguage) || null;
    } catch (_) { /* Older players have no tracklist option. */ }
    const next = replacement || { ...track };
    delete next.translationLanguage;
    try {
      player.setOption('captions', 'track', next);
      agDebug('captions: auto-translation turned off', videoId, track.languageCode);
    } catch (error) { agDebug('captions: could not change track', error); }
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => check(attempts), 300);
  };

  document.addEventListener('yt-navigate-finish', schedule);
  document.addEventListener('yt-player-updated', schedule);
  // A new video in the same player (playlist, autoplay) only fires media events.
  document.addEventListener('loadeddata', event => { if (event.target?.tagName === 'VIDEO') schedule(); }, true);
  schedule();
})();
