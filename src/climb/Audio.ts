import { junoClip, JUNO_LINES, type JunoCue } from './contracts';

const melody = [72, 76, 79, 76, 74, 77, 81, 77, 71, 74, 79, 74, 69, 72, 76, 72];
const bass = [48, 50, 43, 45];
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class ClimbAudio {
  private context?: AudioContext;
  private music?: GainNode;
  private voice?: GainNode;
  private talking?: AudioBufferSourceNode;
  private clips = new Map<string, AudioBuffer>();
  private step = 0;
  private beatAt = 0;
  private heartbeatAt = 0;
  private duckUntil = 0;
  enabled = false;

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.resume();
    else this.pause();
    return this.enabled;
  }

  resume() {
    if (!this.enabled) return;
    try {
      if (!this.context) {
        const context = new AudioContext();
        this.context = context;
        this.music = context.createGain();
        this.voice = context.createGain();
        this.music.gain.value = 0.24;
        this.voice.gain.value = 0.65;
        this.music.connect(context.destination);
        this.voice.connect(context.destination);
        for (const cue of Object.keys(JUNO_LINES) as JunoCue[]) {
          for (const take of JUNO_LINES[cue].keys()) {
            const clipId = junoClip(cue, take);
            void fetch(`/assets/juno/${clipId}.mp3`)
              .then((response) => {
                if (!response.ok) throw new Error('Voice clip unavailable');
                return response.arrayBuffer();
              })
              .then((data) => context.decodeAudioData(data))
              .then((clip) => this.clips.set(clipId, clip))
              .catch(() => {});
          }
        }
      }
      if (this.context.state !== 'running') void this.context.resume().catch(() => {});
    } catch {
      // Captions still work on devices without Web Audio.
    }
  }

  pause() {
    this.talking?.stop();
    this.talking = undefined;
    this.duckUntil = 0;
    void this.context?.suspend().catch(() => {});
  }

  close() {
    void this.context?.close().catch(() => {});
  }

  speak(cue: JunoCue, take: number) {
    const context = this.context;
    const voice = this.voice;
    const clip = this.clips.get(junoClip(cue, take));
    if (!this.enabled || context?.state !== 'running' || !voice || !clip) return;
    this.talking?.stop();
    const source = context.createBufferSource();
    source.buffer = clip;
    source.connect(voice);
    source.onended = () => {
      source.disconnect();
      if (this.talking === source) this.talking = undefined;
    };
    this.talking = source;
    this.duckUntil = context.currentTime + clip.duration + 0.15;
    source.start();
  }

  tick(active: boolean, nearTop: boolean, hold: number) {
    const context = this.context;
    const music = this.music;
    if (!this.enabled || context?.state !== 'running' || !music) return;
    const now = context.currentTime;
    const target = now < this.duckUntil ? 0.095 : hold > 0 ? 0.32 : nearTop ? 0.29 : 0.22;
    if (Math.abs(music.gain.value - target) > 0.005) music.gain.setTargetAtTime(target, now, 0.06);
    if (!active) return;
    if (hold > 0) {
      if (now >= this.heartbeatAt) {
        this.tone(84, 0.14, 0.31, now, 'sine', 44);
        this.tone(73, 0.16, 0.2, now + 0.16, 'sine', 38);
        this.heartbeatAt = now + Math.max(0.45, 0.94 - hold * 0.044);
      }
      return;
    }
    this.heartbeatAt = 0;
    if (now < this.beatAt) return;
    const index = this.step++ % melody.length;
    const interval = nearTop ? 0.245 : 0.3;
    this.tone(hz(melody[index]), interval * 0.86, index % 2 ? 0.085 : 0.13, now, 'sine');
    if (index % 4 === 0) this.tone(hz(bass[index / 4]), interval * 2.1, 0.19, now, 'triangle');
    this.beatAt = now + interval;
  }

  effect(kind: 'impact' | 'win') {
    const now = this.context?.currentTime ?? 0;
    if (kind === 'impact') this.tone(145, 0.17, 0.34, now, 'triangle', 47, this.voice);
    else {
      for (const [i, note] of [60, 67, 72, 76].entries())
        this.tone(hz(note), 0.34, 0.12, now + i * 0.08, 'triangle', undefined, this.voice);
    }
  }

  private tone(
    frequency: number,
    duration: number,
    level: number,
    at: number,
    type: OscillatorType,
    endFrequency?: number,
    destination = this.music,
  ) {
    const context = this.context;
    if (!this.enabled || context?.state !== 'running' || !destination) return;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    if (endFrequency)
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + duration);
    envelope.gain.setValueAtTime(0.001, at);
    envelope.gain.linearRampToValueAtTime(level, at + 0.018);
    envelope.gain.exponentialRampToValueAtTime(0.001, at + duration);
    oscillator.connect(envelope);
    envelope.connect(destination);
    oscillator.start(at);
    oscillator.stop(at + duration);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
  }
}
