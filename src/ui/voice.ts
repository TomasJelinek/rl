import type { Character } from '../sim/agent/character.ts';
import type { Sim } from '../sim/sim.ts';
import type { Utterance } from '../sim/talk/types.ts';

/** One pip of a voice: when it starts after the first, how high, how loud, how long. */
export interface Pip {
  at: number;
  hertz: number;
  gain: number;
  seconds: number;
}

/** The pitch someone speaks at when their family file does not say. */
const PITCH: Record<Character['stage'], number> = { child: 440, teen: 330, adult: 220 };
const PIP_SECONDS = 0.05;
const PIP_GAP = 0.085;
const MOST_PIPS = 9;
const LOUDNESS = 0.035;

export function pitchOf(c: Character): number {
  return c.speech.pitch ?? PITCH[c.stage];
}

/**
 * The blips for one thing said (docs/design.md section 8.7): one pip a
 * syllable or so, at the speaker's own pitch, wandering a little with the
 * letters so that no two sentences sound alike. A question rises at the end;
 * a shout is louder; a mumble is soft.
 */
export function blips(text: string, pitch: number, tone: string): Pip[] {
  const words = text.split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
  const pips: Pip[] = [];
  const loud = /!["')]?$/.test(text) || tone === 'angry' || tone === 'excited';
  const soft = /…$/.test(text) || tone === 'sad' || tone === 'ashamed';
  const gain = LOUDNESS * (loud ? 1.5 : soft ? 0.6 : 1);
  let at = 0;
  for (const word of words) {
    const syllables = Math.max(1, Math.min(3, (word.match(/[aeiouy]+/gi) ?? []).length));
    for (let s = 0; s < syllables && pips.length < MOST_PIPS; s++) {
      // The letters steer the tune: the same sentence always sounds the same.
      const code = word.charCodeAt((s * 2) % word.length);
      const step = (code % 7) - 3;
      pips.push({ at, hertz: pitch * 2 ** (step / 12), gain, seconds: PIP_SECONDS });
      at += PIP_GAP;
    }
    // A breath between words, a longer one after a comma or a full stop.
    at += /[,.!?…]$/.test(word) ? 0.09 : 0.02;
    if (pips.length >= MOST_PIPS) break;
  }
  const last = pips[pips.length - 1];
  if (last && /\?["')]?$/.test(text)) last.hertz *= 1.35;
  if (last) last.seconds *= 1.6;
  return pips;
}

/**
 * Voice blips: a few soft pips for whatever is said in view at 1x. The sound
 * starts with the first click or key, as browsers require. It only reads the
 * simulation.
 */
export class Voices {
  enabled = true;
  private context: AudioContext | null = null;
  private heard: number;
  private readonly sim: Sim;
  private readonly audible: (speaker: Character) => boolean;

  /** `audible` says whether a speaker can be heard right now: on the floor in view, and the game at 1x. */
  constructor(sim: Sim, audible: (speaker: Character) => boolean) {
    this.sim = sim;
    this.audible = audible;
    this.heard = sim.saidCount;
    // Browsers only let sound start from a click or a key: every one of them is a chance to.
    const wake = (): void => {
      try {
        this.context ??= new AudioContext();
        if (this.context.state === 'suspended') void this.context.resume();
      } catch {
        this.context = null;
      }
    };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }

  /** Called every frame. */
  update(): void {
    const sim = this.sim;
    if (sim.saidCount === this.heard) return;
    const from = this.heard;
    this.heard = sim.saidCount;
    if (!this.enabled || !this.context || this.context.state !== 'running') return;
    // Only what was said since the last frame, and no more than a couple at once.
    let played = 0;
    for (let i = sim.said.length - 1; i >= 0 && played < 2; i--) {
      const utterance = sim.said[i]!;
      if (utterance.id < from) break;
      const speaker = sim.characters[utterance.speaker];
      if (!speaker || !this.audible(speaker)) continue;
      this.play(utterance, speaker);
      played++;
    }
  }

  private play(utterance: Utterance, speaker: Character): void {
    const context = this.context!;
    const start = context.currentTime + 0.02;
    for (const pip of blips(utterance.text, pitchOf(speaker), utterance.tone)) {
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.type = 'triangle';
      tone.frequency.value = pip.hertz;
      const at = start + pip.at;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(pip.gain, at + 0.008);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + pip.seconds);
      tone.connect(volume).connect(context.destination);
      tone.start(at);
      tone.stop(at + pip.seconds + 0.02);
    }
  }
}
