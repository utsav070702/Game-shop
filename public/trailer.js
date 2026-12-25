// The trailer under the poster. The video itself is only fetched after a click on play.
let stop = () => {};
/** Ends the video, for when the page of a game closes or changes. A video taken off the page would go on playing sound. */
export const stopTrailer = () => { stop(); stop = () => {}; };

/** Fills the box: a picture with a play button, or a link to a search when no store has a trailer. */
export function showTrailer(box, t, { name, image, esc, link }) {
  const search = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} official trailer`)}`;
  const other = (text) => { box.innerHTML = `<h3>Trailer</h3><p class="meta">${text} <a href="${esc(search)}" target="_blank" rel="noopener">Search YouTube for one</a></p>`; };
  if (!t || t.none) return other(t && !t.failed ? 'No store has a trailer for this game.' : 'The trailer couldn’t be loaded right now.');
  const picture = t.image ?? (t.youtube ? `https://i.ytimg.com/vi/${t.youtube}/hqdefault.jpg` : image);
  box.innerHTML = `<h3>Trailer</h3><div class="screen"><button type="button" class="play" aria-label="Play the trailer of ${esc(name)}">${link(picture) ? `<img src="${link(picture)}" alt="" referrerpolicy="no-referrer">` : ''}<span aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path fill="currentColor" d="M8 5.2v13.6c0 .8.9 1.3 1.6.9l10.6-6.8c.6-.4.6-1.4 0-1.8L9.6 4.3c-.7-.4-1.6.1-1.6.9z"/></svg></span></button></div>`;
  box.querySelector('.play').addEventListener('click', () => play(box.querySelector('.screen'), t, name, picture, () => { stopTrailer(); other('The trailer couldn’t be played here.'); }));
}

async function play(screen, t, name, picture, fail) {
  stopTrailer();
  if (t.youtube) {
    const frame = Object.assign(document.createElement('iframe'), { src: `https://www.youtube-nocookie.com/embed/${t.youtube}?autoplay=1&rel=0&playsinline=1`, title: `Trailer of ${name}`, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowFullscreen: true });
    screen.replaceChildren(frame);
    frame.focus();
    stop = () => frame.remove();
    return;
  }
  const video = Object.assign(document.createElement('video'), { controls: true, playsInline: true, preload: 'auto' });
  video.setAttribute('aria-label', `Trailer of ${name}`);
  if (picture) video.poster = picture;
  let hls, over = false;
  stop = () => { over = true; hls?.destroy(); video.pause(); video.removeAttribute('src'); video.load(); };
  screen.replaceChildren(video);
  video.focus();
  const broken = () => { if (!over) fail(); };
  // A browser may refuse to start with sound. Its own play button is there then.
  const start = () => video.play().catch(() => {});
  const direct = (src) => { video.addEventListener('error', broken); video.src = src; start(); };
  if (!t.hls) return direct(t.mp4);
  // Safari plays these streams by itself. Other browsers need hls.js, which is fetched on the first play.
  if (!('MediaSource' in window) && video.canPlayType('application/vnd.apple.mpegurl')) return direct(t.hls);
  let Hls;
  try { ({ default: Hls } = await import('./vendor/hls/hls.min.js')); } catch { return broken(); }
  if (over) return;
  if (!Hls.isSupported()) return t.mp4 ? direct(t.mp4) : broken();
  // Starts sharp instead of blurry, and steps down by itself on a slow connection.
  hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20, abrEwmaDefaultEstimate: 4e6 });
  let repaired = false;
  hls.on(Hls.Events.ERROR, (_, e) => {
    if (!e.fatal) return;
    if (e.type === Hls.ErrorTypes.MEDIA_ERROR && !repaired) { repaired = true; hls.recoverMediaError(); } else broken();
  });
  hls.loadSource(t.hls);
  hls.attachMedia(video);
  start();
}
