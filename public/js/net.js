// A WebSocket to the server that reconnects by itself (phones sleep, Wi-Fi drops).
// Every (re)connect starts with a hello, so the server knows who this is again.
//
// The website only (a room there sends a `ping` message every 30 s, the laptop server never does): a watchdog for
// the socket that died without saying so, which a phone leaves behind after a trip to another app or a locked
// screen. Coming back after more than AWAY_MS hidden, the old socket isn't trusted: a new one is made. And when
// nothing at all has arrived for QUIET_MS (two missed pings) while the page is showing, the same. Until the first
// `ping` has been seen none of this runs, so on the laptop this file behaves exactly as before.
const AWAY_MS = 30_000;
const QUIET_MS = 70_000;
const CHECK_MS = 5000;
// (The browser tests shorten the limits for a moment through `globalThis.proquizWatchdog = { away, quiet }`.)
const limit = (name, usual) => globalThis.proquizWatchdog?.[name] ?? usual;

// `path` is the WebSocket's path on the server (`/ws` on the laptop; the website gives a room's path, see env.js).
export function connect({ role, teamId = () => null, onMessage, onStatus = () => {}, extra = {}, path = '/ws' }) {
  let ws = null;
  let delay = 500;
  let retry = null;
  let clockOffset = 0; // server time − our time, for countdowns
  let stopped = false; // the server said goodbye (the host quit ProQuiz): no more reconnecting
  let watched = false; // the website: a `ping` has been seen, so the watchdog is on
  let lastHeard = Date.now(); // when the last message came (or the socket opened)
  let hiddenAt = null; // when the page was last hidden

  function open() {
    clearTimeout(retry);
    if (stopped) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`);
    ws.onopen = () => {
      delay = 500;
      lastHeard = Date.now();
      ws.send(JSON.stringify({ type: 'hello', role, teamId: teamId(), ...extra }));
      onStatus(true);
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      lastHeard = Date.now();
      // The website's server has no built-in ping, so it asks in a message; the laptop server never sends this.
      if (msg.type === 'ping') {
        watch();
        return ws.send('{"type":"pong"}');
      }
      // Fair buzzing: the server measures our clock. Answer at once with a stopwatch that never jumps.
      if (msg.type === 'clock') return ws.send(JSON.stringify({ type: 'clock', id: msg.id, t: performance.now() }));
      if (msg.serverNow) clockOffset = msg.serverNow - Date.now();
      // ProQuiz was quit on the host laptop: the page shows that and never tries to connect again.
      if (msg.type === 'bye') stopped = true;
      onMessage(msg);
    };
    ws.onclose = () => {
      if (stopped) return;
      onStatus(false);
      retry = setTimeout(open, delay);
      delay = Math.min(delay * 2, 5000);
    };
  }

  // The watchdog's way out: drop the socket we have without waiting for it to notice, and connect again.
  function renew() {
    if (stopped) return;
    const old = ws;
    if (old) {
      old.onopen = old.onmessage = old.onclose = null; // whatever it still does is no longer ours
      try {
        old.close();
      } catch {
        // already gone
      }
    }
    onStatus(false);
    delay = 500;
    lastHeard = Date.now();
    open();
  }

  // Turned on by the first `ping` (the website): a socket that says it is open but has been silent too long.
  function watch() {
    if (watched) return;
    watched = true;
    setInterval(() => {
      if (!document.hidden && ws?.readyState === WebSocket.OPEN && Date.now() - lastHeard > limit('quiet', QUIET_MS)) renew();
    }, CHECK_MS);
  }

  // Coming back to the page (phone unlocked): reconnect straight away instead of waiting.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    if (ws && ws.readyState === WebSocket.CLOSED) {
      delay = 500;
      open();
    } else if (ws?.readyState === WebSocket.OPEN) {
      if (watched && away > limit('away', AWAY_MS)) renew(); // away that long, the socket may be dead and not know it
      else ws.send(JSON.stringify({ type: 'resync' })); // the stopwatch may have paused while the page was hidden
    }
  });

  open();
  return {
    send(msg) {
      if (ws?.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
    // Our stopwatch, sent with a buzz so the server can tell when the button was really pressed.
    stamp: () => performance.now(),
    // Server-clock "now", so a deadline from the server counts down correctly here.
    now: () => Date.now() + clockOffset,
  };
}
