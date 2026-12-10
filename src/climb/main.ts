import { ClimbAudio } from './Audio';
import {
  CLIMB_GIFTS,
  CLIMB_JUMP_PATH,
  CLIMB_SOCKET,
  DROP_LABELS,
  JUNO_LINES,
  type JunoCue,
  type AudienceAction,
  type ClimbMessage,
} from './contracts';
import { DemoClimb } from './Demo';
import { LiveMotion } from './LiveMotion';
import { summitStage, Run, HOLD_TIME, SUMMIT, type RunFrame } from './Run';
import { ClimbView } from './View';
import './style.css';

const flags = new URLSearchParams(location.search);
document.body.classList.add('broadcast');

document.getElementById('app')!.innerHTML = `
  <div id="ramp"></div><div id="prop-labels" aria-hidden="true"></div>
  <div class="vignette"></div>
  <header class="race-hud">
    <div class="identity"><i aria-hidden="true"></i><h1>SUMMIT <em>RUSH</em></h1><span id="live-state">WAITING FOR LIVE</span></div>
    <div class="stats"><div><b id="wins">0</b><small>WINS</small></div><button id="sound-toggle" type="button" aria-pressed="false" aria-label="Enable game sound">🔇</button></div>
    <div class="progress">
      <span>SUMMIT</span><div class="meter"><i id="progress"></i></div><b id="distance">0 / ${SUMMIT} m</b>
    </div>
    <section class="audience" aria-label="TikTok viewer controls">
      <p><b>10 likes</b> drop a boulder <span>·</span> <b>Follow</b> drops a hauler</p>
      <ul>${CLIMB_GIFTS.map((gift) => `<li><img src="/assets/gifts/${gift.icon}.webp" alt=""><span><b>${gift.name}</b><small>${gift.label}</small></span></li>`).join('')}</ul>
    </section>
    <aside id="action" class="action" role="status" hidden>
      <img id="action-avatar" alt="" hidden><div><b id="action-name"></b><small id="action-effect"></small></div>
    </aside>
  </header>
  <section id="hold" class="countdown" aria-label="Summit countdown" hidden>
    <small>HOLD THE TOP</small><div class="countdown-ring"><b id="clock"></b></div>
    <span id="hold-time"></span>
  </section>
  <div id="juno-caption" class="juno-caption" role="status" hidden></div>
  <section id="start-prompt" class="game-prompt" hidden></section>
  <section id="race-result" class="game-prompt result" role="status" hidden>
    <span id="result-title"></span><p id="result-description"></p>
  </section>
`;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const rehearsal = flags.get('rehearsal') === '1';
const demo = flags.get('demo') === '1' ? new DemoClimb(rehearsal) : undefined;
let run: RunFrame = demo?.run ?? new Run();
const motion = new LiveMotion();
if (demo) el('live-state').textContent = 'DEMO';
const sound = new ClimbAudio();
let stopped = false;
let socket: WebSocket | undefined;
let reconnect: ReturnType<typeof setTimeout> | undefined;
let retry = 0;
let actionUntil = 0;
let frame = 0;
let lastResult: Run['result'];
let live = false;
let awaitingFrame = true;
let lastHold = 0;
let lastDodges = 0;
let lastStage = 0;
let lastImpactAt = -Infinity;
let captionUntil = 0;
let nextSpeechAt = 0;
const nextTake = new Map<JunoCue, number>();
const acknowledgedGifts = new Set<string>();

function react(cue: JunoCue, urgent = false) {
  const now = performance.now();
  if (now < nextSpeechAt && !urgent) return false;
  nextSpeechAt = now + (cue === 'hit' || cue === 'hardHit' ? 2700 : 13000);
  const caption = el('juno-caption');
  const takes = JUNO_LINES[cue];
  const take = nextTake.get(cue) ?? 0;
  nextTake.set(cue, (take + 1) % takes.length);
  caption.textContent = takes[take];
  caption.dataset.cue = cue;
  caption.hidden = false;
  captionUntil = now + (cue === 'hit' ? 1050 : 3100);
  sound.speak(cue, take);
  return true;
}

function updateLive(value: boolean) {
  if (live !== value) {
    run = new Run();
    motion.reset();
    el('action').hidden = true;
    actionUntil = 0;
    captionUntil = 0;
    nextSpeechAt = 0;
    acknowledgedGifts.clear();
  }
  live = value;
  el('live-state').textContent = live ? 'LIVE' : 'WAITING FOR LIVE';
  el('live-state').classList.toggle('live', live);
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
        motion.receive(run, message.frame, performance.now());
        run = message.frame;
        if (awaitingFrame) {
          lastHold = run.hold;
          lastDodges = run.dodges;
          awaitingFrame = false;
        }
        if (message.action) notice(message.action);
      } else if (message.type === 'reaction' && live) {
        const header = el('app');
        header.classList.remove('crowd-burst');
        requestAnimationFrame(() => header.classList.add('crowd-burst'));
        react(message.cue, true);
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
  motion.reset();
  awaitingFrame = true;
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
}

function renderHud(now: number) {
  const showHold = run.hold > 0 && !run.result;
  el('hold').hidden = !showHold;
  const stage = showHold ? summitStage(run.hold) : 0;
  if (showHold) {
    el('hold').style.setProperty('--hold-progress', `${(run.hold / HOLD_TIME) * 360}deg`);
    const seconds = Math.ceil(HOLD_TIME - run.hold);
    el('hold-time').textContent = `${seconds}s remaining`;
    if (stage !== lastStage) el('clock').textContent = String(stage);
  }
  lastStage = stage;
  if (showHold && lastHold === 0) react('summit', true);
  if (lastHold >= 6 && run.hold === 0 && !run.result && live) react('summitLost', true);
  lastHold = showHold ? run.hold : 0;
  el('wins').textContent = String(run.wins);
  el('distance').textContent = `${Math.floor(run.runner.distance)} / ${SUMMIT} m`;
  el('progress').style.width = `${(run.runner.distance / SUMMIT) * 100}%`;
  el('race-result').hidden = !run.result;
  if (run.result !== lastResult) {
    if (run.result === 'win') {
      el('result-title').textContent = 'Summit reached';
      el('result-description').textContent = '+1 win · Next run in a moment';
      react('win', true);
      sound.effect('win');
    }
    lastResult = run.result;
  }
  if (now >= actionUntil) el('action').hidden = true;
  if (now >= captionUntil) el('juno-caption').hidden = true;
}

function start(view: ClimbView) {
  let lastTime = performance.now();
  let lastHud = -Infinity;
  const tick = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    const alpha = demo ? demo.advance(Date.now()) : motion.alpha(now);
    view.draw(run, demo?.previous ?? motion.previous ?? run.runner, alpha, dt);
    const hit = run.impacts.find(
      (item) => item.hit && Math.abs(item.distance - run.runner.distance) < 5,
    );
    if (hit?.hit) {
      const { giftSeries, propId } = hit.hit;
      const badge = document.querySelector(`[data-prop-id="${propId}"]`);
      badge?.classList.add('prop-hit');
      if (giftSeries && !acknowledgedGifts.has(giftSeries) && react('giftHit')) {
        acknowledgedGifts.add(giftSeries);
        if (acknowledgedGifts.size > 512)
          acknowledgedGifts.delete(acknowledgedGifts.values().next().value!);
      } else react(hit.strength >= 1 ? 'hardHit' : 'hit');
    } else if (run.dodges > lastDodges) react('dodge');
    lastDodges = run.dodges;
    if (
      now - lastImpactAt > 160 &&
      run.impacts.some((item) => Math.abs(item.distance - run.runner.distance) < 13)
    ) {
      sound.effect('impact');
      lastImpactAt = now;
    }
    sound.tick(
      Boolean(demo || (live && !awaitingFrame)) && !run.result,
      run.runner.distance >= SUMMIT - 100,
      run.hold,
    );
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
  const audioButton = el<HTMLButtonElement>('sound-toggle');
  audioButton.addEventListener(
    'click',
    () => {
      const enabled = sound.toggle();
      audioButton.textContent = enabled ? '🔊' : '🔇';
      audioButton.setAttribute('aria-pressed', String(enabled));
      audioButton.setAttribute('aria-label', enabled ? 'Mute game sound' : 'Enable game sound');
    },
    { signal: controls.signal },
  );
  document.addEventListener('pointerdown', () => sound.resume(), { signal: controls.signal });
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
    if (document.hidden) {
      sound.pause();
      disconnect();
    } else {
      sound.resume();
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
      sound.close();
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
