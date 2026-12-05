import { Sound } from '../audio/Sound';
import {
  CLIMB_GIFTS,
  CLIMB_SOCKET,
  DROP_LABELS,
  type AudienceAction,
  type ClimbMessage,
} from './contracts';
import { summitStage, Run, STEP, SUMMIT } from './Run';
import { ClimbView } from './View';
import './style.css';

const flags = new URLSearchParams(location.search);
document.body.classList.add('broadcast');

document.getElementById('app')!.innerHTML = `
  <div id="ramp"></div><div id="prop-labels" aria-hidden="true"></div>
  <div class="vignette"></div>
  <header class="race-hud">
    <div class="identity"><i aria-hidden="true"></i><h1>SUMMIT <em>RUSH</em></h1><span id="live-state">WAITING FOR LIVE</span></div>
    <div id="hold" class="countdown" hidden><b id="clock" class="holding"></b><small>HOLD THE TOP</small></div>
    <div class="stats"><b id="wins">0</b><small>WINS</small></div>
    <div class="progress">
      <span>SUMMIT</span><div class="meter"><i id="progress"></i></div><b id="distance">0 / ${SUMMIT} m</b>
    </div>
  </header>
  <section id="start-prompt" class="game-prompt" hidden></section>
  <section id="race-result" class="game-prompt result" role="status" hidden>
    <span id="result-title"></span><p id="result-description"></p>
  </section>
  <aside id="action" class="action" role="status" hidden>
    <img id="action-avatar" alt="" hidden><div><b id="action-name"></b><small id="action-effect"></small></div>
  </aside>
  <footer class="race-footer">
    <section class="audience" aria-label="TikTok viewer controls">
      <p><b>10 likes</b> drop a boulder <span>·</span> <b>Follow</b> drops a hauler</p>
      <ul>${CLIMB_GIFTS.map((gift) => `<li><img src="/assets/gifts/${gift.icon}.webp" alt=""><span><b>${gift.name}</b><small>${gift.label}</small></span></li>`).join('')}</ul>
    </section>
  </footer>
`;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let run = new Run();
const demo = flags.get('demo') === '1';
if (demo) el('live-state').textContent = 'DEMO';
const sound = new Sound();
let stopped = false;
let socket: WebSocket | undefined;
let reconnect: ReturnType<typeof setTimeout> | undefined;
let retry = 0;
let actionUntil = 0;
let frame = 0;
let lastResult: Run['result'];
let live = false;

function updateLive(value: boolean) {
  if (live !== value) {
    run = new Run();
    el('action').hidden = true;
    actionUntil = 0;
  }
  live = value;
  el('live-state').textContent = live ? 'LIVE' : 'WAITING FOR LIVE';
  el('live-state').classList.toggle('live', live);
  if (!live) run.clearAudience();
}
function connect() {
  if (stopped || demo) return;
  socket = new WebSocket(
    `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${CLIMB_SOCKET}`,
  );
  socket.onopen = () => {
    retry = 0;
  };
  socket.onmessage = ({ data }) => {
    try {
      const message = JSON.parse(data) as ClimbMessage;
      if (message.type === 'status') updateLive(message.live);
      else if (message.type === 'action' && live) run.offer(message.action);
    } catch {
      // Ignore malformed frames and keep the local run playable.
    }
  };
  socket.onclose = () => {
    updateLive(false);
    if (!stopped) reconnect = setTimeout(connect, Math.min(10000, 600 * 2 ** retry++));
  };
  socket.onerror = () => socket?.close();
}

function notice(action: AudienceAction) {
  const image = el<HTMLImageElement>('action-avatar');
  image.hidden = !action.avatar;
  if (action.avatar) image.src = action.avatar;
  else image.removeAttribute('src');
  el('action-name').textContent = action.name;
  el('action-effect').textContent =
    action.effect === 'boost' ? 'Speed boost' : DROP_LABELS[action.effect];
  el('action').hidden = false;
  actionUntil = performance.now() + 2700;
  if (action.effect === 'boost') sound.play('gift');
}

function renderHud(now: number) {
  const showHold = run.hold > 0 && !run.result;
  el('hold').hidden = !showHold;
  if (showHold) el('clock').textContent = String(summitStage(run.hold));
  el('wins').textContent = String(run.wins);
  el('distance').textContent = `${Math.floor(run.runner.distance)} / ${SUMMIT} m`;
  el('progress').style.width = `${(run.runner.distance / SUMMIT) * 100}%`;
  el('race-result').hidden = !run.result;
  if (run.result !== lastResult) {
    if (run.result === 'win') {
      el('result-title').textContent = 'Summit reached';
      el('result-description').textContent = '+1 win · Next run in a moment';
      sound.play('wave');
    }
    lastResult = run.result;
  }
  if (now >= actionUntil) el('action').hidden = true;
}

function start(view: ClimbView) {
  let lastTime = performance.now();
  let lastHud = -Infinity;
  let accumulator = 0;
  const previous = { ...run.runner };
  const tick = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    accumulator += dt;
    run.impacts.length = 0;
    while (accumulator >= STEP) {
      const input = run.autoInput();
      Object.assign(previous, run.runner);
      const action = live || demo ? run.step(input) : undefined;
      if (
        Math.abs(previous.distance - run.runner.distance) > 2 ||
        Math.abs(previous.x - run.runner.x) > 2
      )
        Object.assign(previous, run.runner);
      if (action) notice(action);
      accumulator -= STEP;
    }
    const impact = run.impacts.find((item) => Math.abs(item.distance - run.runner.distance) < 13);
    if (impact)
      sound.play(impact.kind === 'fall' ? 'defeat' : impact.kind === 'meteor' ? 'nova' : 'hit');
    view.draw(run, previous, accumulator / STEP, dt);
    if (now - lastHud > 45) {
      renderHud(now);
      lastHud = now;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

try {
  const view = new ClimbView(el('ramp'), el('prop-labels'));
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
  // iOS releases the screen lock when TikTok or another app takes the foreground.
  let screenLock: WakeLockSentinel | undefined;
  const keepAwake = async () => {
    if (!document.hidden && !screenLock && 'wakeLock' in navigator) {
      try {
        screenLock = await navigator.wakeLock.request('screen');
        screenLock.addEventListener(
          'release',
          () => {
            screenLock = undefined;
          },
          { once: true },
        );
      } catch {
        /* The system may decline in Low Power Mode. */
      }
    }
  };
  void keepAwake();
  document.addEventListener('visibilitychange', keepAwake);
  connect();
  start(view);
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      document.removeEventListener('visibilitychange', keepAwake);
      void screenLock?.release();
      stopped = true;
      cancelAnimationFrame(frame);
      clearTimeout(reconnect);
      socket?.close();
      view.dispose();
    });
  }
} catch (error) {
  console.error(error);
  document.body.classList.add('unsupported');
  el('start-prompt').hidden = false;
  el('start-prompt').innerHTML =
    '<span>3D rendering is unavailable</span><p>Open Summit Rush in a browser with WebGL 2 enabled.</p>';
}
