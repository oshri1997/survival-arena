import { Run, STEP, SUMMIT } from './Run';

function demoStartTime() {
  const now = Date.now();
  try {
    const key = 'summit-rush.demo-start.v1';
    const saved = Number(localStorage.getItem(key));
    if (saved > 0 && saved <= now) return saved;
    localStorage.setItem(key, String(now));
  } catch {
    // The current demo can still advance if browser storage is unavailable.
  }
  return now;
}

export class DemoClimb {
  readonly run: Run;
  readonly previous: Run['runner'];
  private readonly startedAt: number;
  private steps = 0;
  private roundSteps = 0;

  constructor(private readonly mode: 'full' | 'rehearsal' | 'impact' | 'opening' = 'full') {
    this.run = new Run(undefined, { opening: mode === 'opening' });
    this.startedAt = mode === 'full' ? demoStartTime() : Date.now();
    if (mode === 'impact') this.run.runner.distance = 110;
    if (mode === 'rehearsal') this.run.runner.distance = SUMMIT - 42;
    this.previous = { ...this.run.runner };
  }

  jump(now: number) {
    this.advance(now);
    return this.run.requestJump();
  }

  advance(now: number) {
    const timeInSteps = (now - this.startedAt) / (1000 * STEP);
    const target = Math.floor(timeInSteps);
    while (this.steps < target) {
      // Complete demo rounds are identical because they have no audience events.
      const skipped = this.roundSteps ? Math.floor((target - this.steps) / this.roundSteps) : 0;
      if (skipped) {
        this.steps += skipped * this.roundSteps;
        this.run.round += skipped;
        this.run.wins += skipped;
      } else {
        Object.assign(this.previous, this.run.runner);
        if (this.mode === 'impact' && this.steps === 95) {
          const { x, distance } = this.run.runner;
          this.run.drop('tank', x, distance + 3.8);
        }
        this.run.step(this.run.autoInput());
        this.steps++;
        if (this.mode === 'full' && !this.roundSteps && this.run.round === 2)
          this.roundSteps = this.steps;
        if (this.run.runner.distance + 2 < this.previous.distance)
          Object.assign(this.previous, this.run.runner);
      }
    }
    return Math.max(0, timeInSteps - this.steps);
  }
}
