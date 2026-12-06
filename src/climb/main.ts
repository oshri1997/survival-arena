import { Sound } from '../audio/Sound';
import {
  CLIMB_GIFTS,
  CLIMB_FRAME_MS,
  CLIMB_JUMP_PATH,
  CLIMB_SOCKET,
  DROP_LABELS,
  type AudienceAction,
  type ClimbMessage,
} from './contracts';
import { DemoClimb } from './Demo';
import { summitStage, Run, SUMMIT, type RunFrame } from './Run';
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
const demo = flags.get('demo') === '1' ? new DemoClimb() : undefined;
let run: RunFrame = demo?.run ?? new Run();
let previous = run.runner;
let lastStateAt: number | undefined;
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
    previous = run.runner;
    lastStateAt = undefined;
    el('action').hidden = true;
    actionUntil = 0;
  }
  live = value;
  el('live-state').textContent = live ? 'LIVE' : 'WAITING FOR LIVE';
  el('live-state').classList.toggle('live', live);
}

function receiveState(next: RunFrame) {
  const now = performance.now();
  const interpolate =
    lastStateAt !== undefined &&
    now - lastStateAt < 250 &&
    next.round === run.round &&
    Math.abs(next.runner.distance - run.runner.distance) < 2 &&
    Math.abs(next.runner.x - run.runner.x) < 2;
  previous = interpolate ? run.runner : next.runner;
  if (interpolate) {
    for (const prop of next.props) {
      const old = run.props.find(({ id }) => id === prop.id);
      if (old) {
        prop.previous = { x: old.x, distance: old.distance, height: old.height, angle: old.angle };
      }
    }
    next.impacts.unshift(...run.impacts.slice(-16));
  }
  run = next;
  lastStateAt = now;
}

function connect() {
  if (stopped || demo || socket || document.hidden) return;
  clearTimeout(reconnect);
  const connection = new WebSocket(
    `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${CLIMB_SOCKET}`,
  );
  socket = connection;
  connection.onopen = () => {
    retry = 0;
  };
  connection.onmessage = ({ data }) => {
    if (socket !== connection) return;
    try {
      const message = JSON.parse(data) as ClimbMessage;
      if (message.type === 'status') updateLive(message.live);
      else if (message.type === 'state' && live) {
        receiveState(message.frame);
        if (message.action) notice(message.action);
      }
    } catch {
      // Ignore malformed frames and keep the local run playable.
    }
  };
  connection.onclose = () => {
    if (socket !== connection) return;
    disconnect();
    if (!stopped && !document.hidden)
      reconnect = setTimeout(connect, Math.min(10000, 600 * 2 ** retry++));
  };
  connection.onerror = () => connection.close();
}

function disconnect() {
  clearTimeout(reconnect);
  const connection = socket;
  socket = undefined;
  lastStateAt = undefined;
  run.impacts.length = 0;
  if (live) {
    el('live-state').textContent = 'RECONNECTING';
    el('live-state').classList.remove('live');
  }
  connection?.close();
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
  const tick = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    const alpha = demo
      ? demo.advance(Date.now())
      : lastStateAt === undefined
        ? 1
        : Math.min(1, Math.max(0, (now - lastStateAt) / CLIMB_FRAME_MS));
    const impact = run.impacts.find((item) => Math.abs(item.distance - run.runner.distance) < 13);
    if (impact)
      sound.play(impact.kind === 'fall' ? 'defeat' : impact.kind === 'meteor' ? 'nova' : 'hit');
    view.draw(run, demo?.previous ?? previous, alpha, dt);
    run.impacts.length = 0;
    if (now - lastHud > 45) {
      renderHud(now);
      lastHud = now;
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

function installJumpControl(canvas: HTMLCanvasElement, signal: AbortSignal) {
  if (!demo && flags.get('control') !== '1') return;
  let authorized = Boolean(demo);
  let pending = false;
  const jump = async () => {
    if (demo) {
      demo.jump(Date.now());
    } else if (authorized && live && socket?.readyState === WebSocket.OPEN && !pending) {
      pending = true;
      try {
        const response = await fetch(CLIMB_JUMP_PATH, { method: 'POST', signal });
        if (response.status === 401) authorized = false;
      } catch {
        // The automatic runner continues through a brief connection interruption.
      } finally {
        pending = false;
      }
    }
  };
  canvas.style.touchAction = 'manipulation';
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.isPrimary && event.button === 0) void jump();
    },
    { signal },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.code !== 'Space' || event.repeat || event.target !== document.body) return;
      event.preventDefault();
      void jump();
    },
    { signal },
  );
  if (demo) return;

  const form = document.createElement('form');
  form.className = 'game-prompt jump-signin';
  form.hidden = true;
  form.innerHTML = `<span>Jump control</span>
    <label>Broadcaster admin key<input name="key" type="password" required autocomplete="current-password"></label>
    <button>Unlock tap to jump</button><p role="status"></p>`;
  el('app').append(form);
  const field = form.querySelector('input')!;
  const feedback = form.querySelector('p')!;
  const unlock = (authenticated: boolean) => {
    authorized = authenticated;
    form.hidden = authenticated;
  };
  void fetch('/api/teams/admin/session', { signal })
    .then((response) => response.json())
    .then((session) => unlock(session.authenticated === true))
    .catch(() => {
      if (!signal.aborted) unlock(false);
    });
  form.addEventListener(
    'submit',
    async (event) => {
      event.preventDefault();
      if (pending) return;
      pending = true;
      feedback.textContent = '';
      try {
        const response = await fetch('/api/teams/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: field.value }),
          signal,
        });
        if (response.ok) {
          form.reset();
          unlock(true);
        } else {
          feedback.textContent =
            response.status === 401 ? 'Incorrect admin key' : 'Try again shortly';
        }
      } catch {
        feedback.textContent = 'Connection interrupted. Try again.';
      } finally {
        pending = false;
      }
    },
    { signal },
  );
  signal.addEventListener('abort', () => form.remove(), { once: true });
}

try {
  const view = new ClimbView(el('ramp'), el('prop-labels'));
  const controls = new AbortController();
  installJumpControl(view.canvas, controls.signal);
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
  const onVisibility = () => {
    if (document.hidden) disconnect();
    else {
      void keepAwake();
      connect();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onVisibility);
  connect();
  start(view);
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      controls.abort();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onVisibility);
      void screenLock?.release();
      stopped = true;
      cancelAnimationFrame(frame);
      disconnect();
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
