// On every website page (docs/dev/web.md "Installing as an app"): registers the service worker, so phones offer to
// install ProQuiz as an app. Added by scripts/web-build.mjs; the laptop version never loads it.
if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Not allowed here (a private window, for instance): the site works the same without it
  });
}
