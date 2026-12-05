import { Sound } from '../audio/Sound';
import {
  CLIMB_GIFTS,
  CLIMB_SOCKET,
  DROP_LABELS,
  type AudienceAction,
  type ClimbMessage,
} from './contracts';
import { HOLD_TIME, Run, STEP, SUMMIT } from './Run';
import { ClimbView } from './View';
import './style.css';

const flags = new URLSearchParams(location.search);
const broadcast = flags.get('broadcast') === '1';
document.body.classList.toggle('broadcast', broadcast);

document.getElementById('app')!.innerHTML = `
  <div id="ramp"></div><div id="prop-labels" aria-hidden="true"></div>
  <div class="vignette"></div>
  <header class="race-hud">
    <div class="identity"><i aria-hidden="true"></i><h1>SUMMIT <em>RUSH</em></h1><span id="live-state">PRACTICE</span></div>
    <div class="countdown"><b id="clock">1:15</b><small id="round">RUN 1</small></div>
    <div class="stats"><b id="wins">0</b><small>WINS</small></div>
    <div class="progress">
      <span>SUMMIT</span><div class="meter"><i id="progress"></i></div><b id="distance">0 / ${SUMMIT} m</b>
    </div>
  </header>
  <section id="start-prompt" class="game-prompt">
    <span>Reach the summit</span>
    <p>Hold the top for ${HOLD_TIME} seconds</p>
    <p class="key-start">Press <kbd>W</kbd> or turn on Auto-run</p>
  </section>
  <section id="race-result" class="game-prompt result" role="status" hidden>
    <span id="result-title"></span><p id="result-description"></p>
  </section>
  <aside id="action" class="action" role="status" hidden>
    <img id="action-avatar" alt="" hidden><div><b id="action-name"></b><small id="action-effect"></small></div>
  </aside>
  <footer class="race-footer">
    <section class="audience" aria-label="TikTok viewer controls">
      <p><b>ROCK</b> in chat rolls a boulder <span>·</span> <b>50 likes</b> boost Juno</p>
      <ul>${CLIMB_GIFTS.map((gift) => `<li><img src="/assets/gifts/${gift.id}.webp" alt=""><span><b>${gift.name}</b><small>${gift.label}</small></span></li>`).join('')}</ul>
    </section>
    <div class="desk-controls">
      <div class="instructions"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move <kbd>Space</kbd> Jump <kbd>R</kbd> Restart</div>
      <div class="buttons">
        <button id="auto" aria-pressed="false">Auto-run</button>
        <details>
          <summary>Test effects</summary>
          <div class="practice-options">
            <button data-effect="boulder"><kbd>1</kbd> Boulder</button>
            <button data-effect="hauler"><kbd>2</kbd> Hauler</button>
            <button data-effect="meteor"><kbd>3</kbd> Meteor</button>
            <button data-effect="boost"><kbd>4</kbd> Boost</button>
          </div>
        </details>
        <button id="sound" aria-pressed="true">Sound on</button>
      </div>
    </div>
    <div class="touch-controls" aria-label="Touch controls">
      <button data-key="a" aria-label="Move left">←</button>
      <button data-key="w" aria-label="Move uphill">↑</button>
      <button data-key="d" aria-label="Move right">→</button>
      <button data-key=" " aria-label="Jump">Jump</button>
    </div>
  </footer>
`;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const run = new Run();
const sound = new Sound();
const keys = new Set<string>();
const controls = new Set([
  'a',
  'd',
  'w',
  's',
  'arrowleft',
  'arrowright',
  'arrowup',
  'arrowdown',
  ' ',
]);
const practice = ['boulder', 'hauler', 'meteor', 'boost'] as const;
let auto = flags.get('auto') === '1';
let stopped = false;
let socket: WebSocket | undefined;
let reconnect: ReturnType<typeof setTimeout> | undefined;
let retry = 0;
let actionUntil = 0;
let frame = 0;
let lastResult: Run['result'];
let live = false;

function setAuto(value: boolean) {
  auto = value;
  el('auto').setAttribute('aria-pressed', String(value));
  el('auto').textContent = value ? 'Auto-run on' : 'Auto-run';
}
setAuto(auto);

function practiceEffect(effect: AudienceAction['effect']) {
  run.offer({ effect, name: 'Practice' });
}
function updateLive(value: boolean) {
  live = value;
  el('live-state').textContent = live ? 'LIVE' : 'PRACTICE';
  el('live-state').classList.toggle('live', live);
  if (!live) run.clearAudience();
}
function connect() {
  if (stopped || flags.get('demo') === '1') return;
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
  el('clock').textContent = showHold
    ? (HOLD_TIME - run.hold).toFixed(1)
    : `${Math.floor(Math.ceil(run.remaining) / 60)}:${String(Math.ceil(run.remaining) % 60).padStart(2, '0')}`;
  el('round').textContent = showHold ? 'HOLD THE TOP' : `RUN ${run.round}`;
  el('clock').classList.toggle('holding', showHold);
  el('wins').textContent = String(run.wins);
  el('distance').textContent = `${Math.floor(run.runner.distance)} / ${SUMMIT} m`;
  el('progress').style.width = `${(run.runner.distance / SUMMIT) * 100}%`;
  el('start-prompt').hidden = Boolean(run.elapsed || auto || broadcast);
  el('race-result').hidden = !run.result;
  if (run.result !== lastResult) {
    if (run.result === 'win') {
      el('result-title').textContent = 'Summit reached';
      el('result-description').textContent = '+1 win · Next run in a moment';
      sound.play('wave');
    } else if (run.result === 'time') {
      el('result-title').textContent = 'Time is up';
      el('result-description').textContent =
        `Best climb: ${Math.floor(run.best)} m · Next run in a moment`;
      sound.play('defeat');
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
      const input = auto
        ? run.autoInput()
        : {
            lateral:
              Number(keys.has('d') || keys.has('arrowright')) -
              Number(keys.has('a') || keys.has('arrowleft')),
            drive:
              Number(keys.has('w') || keys.has('arrowup')) -
              Number(keys.has('s') || keys.has('arrowdown')) * 0.52,
            jump: keys.has(' '),
          };
      Object.assign(previous, run.runner);
      const action = run.step(input);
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

function installControls() {
  el('auto').addEventListener('click', () => setAuto(!auto));
  el('sound').addEventListener('click', () => {
    const muted = sound.toggle();
    el('sound').setAttribute('aria-pressed', String(!muted));
    el('sound').textContent = muted ? 'Sound off' : 'Sound on';
  });
  document.querySelectorAll<HTMLButtonElement>('[data-effect]').forEach((button) => {
    button.addEventListener('click', () =>
      practiceEffect(button.dataset.effect as AudienceAction['effect']),
    );
  });
  document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((button) => {
    const key = button.dataset.key!;
    button.addEventListener('pointerdown', (event) => {
      button.setPointerCapture(event.pointerId);
      if (auto) setAuto(false);
      keys.add(key);
    });
    button.addEventListener('lostpointercapture', () => keys.delete(key));
  });
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (
      key === ' ' &&
      (event.target instanceof HTMLButtonElement ||
        (event.target instanceof HTMLElement && event.target.tagName === 'SUMMARY'))
    )
      return;
    if (controls.has(key)) {
      event.preventDefault();
      if (auto && !event.repeat) setAuto(false);
      keys.add(key);
    }
    if (event.repeat) return;
    sound.unlock();
    if (key === 'r') run.restart();
    if (key === 't') setAuto(!auto);
    const simulated = practice[Number(key) - 1];
    if (simulated) practiceEffect(simulated);
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
}

try {
  const view = new ClimbView(el('ramp'), el('prop-labels'));
  installControls();
  connect();
  start(view);
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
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
  el('start-prompt').innerHTML =
    '<span>3D rendering is unavailable</span><p>Open Summit Rush in a browser with WebGL 2 enabled.</p>';
}
