import { CLEAN, WORTH_CLEANING } from '../agent/actions.ts';
import { hasQuirk, type Character } from '../agent/character.ts';
import { suits } from '../agent/decide.ts';
import { addStress } from '../agent/feelings.ts';
import { bond } from '../agent/social.ts';
import { TICKS_PER_DAY, TICKS_PER_GAME_HOUR, TICKS_PER_GAME_MINUTE } from '../core/calendar.ts';
import { lowerFirst, the } from '../core/text.ts';
import { SEEN, findBelief, learn } from '../mind/beliefs.ts';
import { remember, type Memory } from '../mind/memory.ts';
import { experience, wronged } from '../mind/mind.ts';
import {
  CERTAIN,
  caseOf,
  caughtLying,
  culpritBelief,
  deedCharge,
  deedClause,
  deedOf,
  deedText,
  hearSighting,
  isSecret,
  learnCulprit,
  lies,
  minds,
  placedAt,
  plausibility,
  spots,
  suspicion,
  tellOff,
  thinksDid,
  verdict,
  whoAsks,
  type Case,
  type Deed,
} from '../mind/secrets.ts';
import { objectRef, person, roomRef, sameRef, thing, type Clause, type Thought } from '../mind/thought.ts';
import type { Sim } from '../sim.ts';
import type { WorldObject } from '../world/types.ts';
import { I, affinity, done, more, short, toldLately, trustIn } from './moves.ts';
import { VERB_ALIAS } from './realise.ts';
import { clauseOf, hearers, homeworkSubject } from './speech.ts';
import { jokeAbout } from './humour.ts';
import { errandFact } from '../voice/voice.ts';
import type { Move, MoveData } from './types.ts';

/**
 * Truth, lies and gossip in conversation (docs/design.md section 8.5): asking
 * around, owning up, denying, pointing at someone else, accusing; stories
 * about people who are not there, which change as they travel; and what a
 * secret is worth to someone who knows it.
 */

/** Stories older than this are no longer told. */
const GOSSIP_DAYS = 3;
/** How sure an accuser is of what they worked out for themselves: enough to act on, not enough to close their ears. */
const HUNCH = 70;
/** How long the price of silence may take to pay. */
const HUSH_DUE = 3 * TICKS_PER_GAME_HOUR;

type Add = (key: string, score: number, about: string[], make: () => Move) => void;

function wantsEven(c: Character, other: Character): boolean {
  return c.desires.some((d) => d.kind === 'even' && d.person === other.id);
}

/** Whether someone keeps quiet about what another did: the children do not tell on each other while they get along. */
function covers(sim: Sim, me: Character, culprit: Character, asker: Character, deed: Deed): boolean {
  if (me.tellOn?.deed === deed.id) return false;
  // Whoever has been paid for their silence keeps it, and so does whoever is waiting to be.
  if (deed.paid.includes(me.id) || sim.deals.some((d) => d.what === 'hush' && d.deed === deed.id && d.to === me.id)) return true;
  if (me.stage === 'adult' || culprit.stage === 'adult' || asker.stage !== 'adult') return false;
  return affinity(me, culprit) >= 25 && !wantsEven(me, culprit);
}

/** Whom a liar points at: a brother or sister before a parent, and the one they like least. */
function scapegoat(sim: Sim, me: Character, asker: Character): Character | null {
  const others = sim.characters.filter((o) => o !== me && o !== asker);
  others.sort((a, b) => Number(a.stage === 'adult') - Number(b.stage === 'adult') || affinity(me, a) - affinity(me, b) || a.id - b.id);
  return others[0] ?? null;
}

/** A parent of someone, to be told on to: the one they would mind hearing it most. */
function minder(sim: Sim, culprit: Character, deed: Deed): Character | null {
  const adults = sim.characters.filter((o) => o !== culprit && o.stage === 'adult' && minds(sim, o, deed));
  return adults.find((o) => culprit.relations[o.id]?.role === 'parent') ?? adults[0] ?? null;
}

/** Something dirty that could be cleaned as the price of silence. */
function chore(sim: Sim, payer: Character): WorldObject | null {
  let best: WorldObject | null = null;
  for (const object of sim.world.objects) {
    if (object.dirt < WORTH_CLEANING || object.users.length > 0 || !sim.catalog.getsDirty(object.type.id)) continue;
    if (!suits(sim, payer, object, CLEAN) || sim.world.roomOf(object)?.bathroom) continue;
    if (!best || object.dirt > best.dirt) best = object;
  }
  return best;
}

function sayable(sim: Sim, clause: Clause): boolean {
  return sim.lang !== null && sim.lang.lexicon.has('verb', VERB_ALIAS[clause.verb] ?? clause.verb);
}

/** The words of whoever spoke last to this listener, for the log. */
function quote(sim: Sim, speaker: Character, listener: Character): string | null {
  for (let i = sim.said.length - 1; i >= 0; i--) {
    const u = sim.said[i]!;
    if (u.speaker === speaker.id && u.to === listener.id) return u.text;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Gossip drifts
// ---------------------------------------------------------------------------

/**
 * A story as this teller tells it. Each retelling may change a detail:
 * make more of it, lose part of it, or get wrong who did it. The careless
 * and the playful distort more, and hearsay more than what was seen.
 */
function retell(sim: Sim, teller: Character, listener: Character, memory: Memory): { clause: Clause; who: number; drift: number } {
  let clause: Clause = { ...memory.clause!, time: 'past' };
  let who = memory.actor!;
  const drift = memory.drift ?? 0;
  let chance = 0.03 + teller.personality.playfulness / 500 + (10 - teller.attributes.perception) / 80;
  if (memory.source !== 'told') chance *= 0.5;
  if (sim.rng.next() >= chance) return { clause, who, drift };
  const roll = sim.rng.next();
  if (roll < 0.6) {
    // Bigger: the bathroom becomes the house, an accident becomes spite.
    if (clause.object?.kind === 'room') clause = { ...clause, object: thing('the:whole-house') };
    else if (memory.deed !== undefined && !clause.how?.includes('on-purpose')) clause = { ...clause, how: [...(clause.how ?? []), 'on-purpose'] };
    else if (!clause.how?.includes('again')) clause = { ...clause, how: [...(clause.how ?? []), 'again'] };
    else return { clause, who, drift };
  } else if (roll < 0.8) {
    // Vaguer: what it was is lost on the way.
    if (!clause.object || clause.object.kind === 'person' || sameRef(clause.object, thing('something'))) return { clause, who, drift };
    clause = { ...clause, object: thing('something') };
    delete clause.how;
  } else {
    // And now it was someone else.
    const others = sim.characters.filter((o) => o.id !== who && o !== teller && o !== listener);
    if (others.length === 0) return { clause, who, drift };
    who = sim.rng.pick(others).id;
    clause = { ...clause, subject: person(who) };
  }
  return { clause, who, drift: drift + 1 };
}

// ---------------------------------------------------------------------------
// Whether there is a reason to go and talk
// ---------------------------------------------------------------------------

/** Whether an accuser still holds to what they accused someone of: nothing since has pointed at anyone else. */
export function standsBy(sim: Sim, accuser: Character, accused: Character): boolean {
  return sim.deeds.some((deed) => deed.by !== accused.id && deed.accused.some((a) => a.by === accuser.id && a.whom === accused.id) && [null, accused.id].includes(thinksDid(accuser, deed, sim.tick)));
}

/** Something to have out with someone, beyond news: a question, an accusation, something to own up to or tell on. */
export function hasBusiness(sim: Sim, c: Character, other: Character): { bonus: number; why: string } | null {
  if (!sim.lang) return null;
  for (const k of c.cases) {
    const deed = deedOf(sim, k.deed);
    if (!deed) continue;
    if (verdict(sim, c, k) === other) return { bonus: 9, why: `has a bone to pick with ${other.name}` };
    if (!k.asked.includes(other.id)) return { bonus: 7, why: 'wants to get to the bottom of it' };
  }
  if (c.tellOn && sim.tick < c.tellOn.until) {
    const deed = deedOf(sim, c.tellOn.deed);
    if (deed && minds(sim, other, deed) && other.id !== deed.by) return { bonus: 8, why: 'is going to tell' };
  }
  if (c.ownUp && sim.tick < c.ownUp.until) {
    const deed = deedOf(sim, c.ownUp.deed);
    if (deed && minds(sim, other, deed)) return { bonus: 8, why: 'has something to own up to' };
  }
  return null;
}

// ---------------------------------------------------------------------------
// What there is to bring up
// ---------------------------------------------------------------------------

export function intrigueTopics(sim: Sim, me: Character, you: Character, add: Add, raised: readonly string[] = []): void {
  const tick = sim.tick;

  // --- What the Voice sent them to say comes before anything of their own (section 9.3).
  const errand = me.errand;
  if (errand && errand.to === you.id && tick < errand.until) {
    const statement = errand.statement;
    const key = `errand:${errand.id}`;
    const over = (): void => {
      if (me.errand === errand) me.errand = null;
    };
    if (statement === null) {
      // Sent to make fun of them: with whatever there is to make fun of, kind or not.
      const joke = jokeAbout(sim, me, you, true);
      if (joke) add(key, 95, [], () => ({ ...more(me, joke.thoughts, 'tease', { joke }), said: over }));
      else {
        over();
        sim.record('refused', me, `${me.name} cannot think of anything funny to say about ${you.name}.`, { person: you.id });
      }
    } else if (statement.what === 'fact') {
      const fact = errandFact(statement);
      const clause = clauseOf(sim, fact);
      if (clause) add(key, 95, [], () => ({ ...more(me, [{ act: 'Inform', content: clause }], 'news', { fact }), said: over }));
    } else {
      const deed = deedOf(sim, statement.deed);
      const culprit = sim.characters[statement.culprit];
      if (deed && culprit) {
        // Said against what they know themselves, it is a lie, and may be seen through.
        const known = thinksDid(me, deed, tick);
        const lie = known !== null && known !== culprit.id;
        if (culprit === you) add(key, 95, [], () => ({ ...more(me, [{ act: 'Accuse', tone: 'irritated', content: deedCharge(sim, deed, you.id) }], 'accuse', { deed: deed.id }), said: () => (over(), void deed.accused.push({ by: me.id, whom: you.id, tick: sim.tick })) }));
        else add(key, 95, [], () => ({ ...more(me, [{ act: 'Inform', content: deedClause(sim, deed, culprit.id) }], 'who.blame', { deed: deed.id, who: culprit.id, ...(lie ? { lie: true } : {}) }), said: over }));
      }
    }
  }

  // One accusation is enough for one conversation, and two questions: more is an interrogation.
  const accused = raised.some((key) => key.startsWith('accuse:'));
  const questions = raised.filter((key) => key.startsWith('who:')).length;

  // --- Getting to the bottom of it: ask, and when it adds up, accuse.
  for (const k of me.cases) {
    const deed = deedOf(sim, k.deed);
    if (!deed) continue;
    if (verdict(sim, me, k) === you) {
      if (accused) continue;
      add(`accuse:${deed.id}`, 70, [], () => ({
        ...more(me, [{ act: 'Accuse', tone: 'angry', content: deedCharge(sim, deed, you.id) }], 'accuse', { deed: deed.id }),
        said: () => deed.accused.push({ by: me.id, whom: you.id, tick: sim.tick }),
      }));
    } else if (!k.asked.includes(you.id) && questions < 2) {
      add(`who:${deed.id}`, 55, [], () => ({
        ...more(me, [whoAsks(sim, deed)], 'who', { deed: deed.id }),
        said: () => {
          if (!k.asked.includes(you.id)) k.asked.push(you.id);
          sim.record('asked', me, `${me.name} asked ${you.name} who ${deedText(sim, deed)}.`, { person: you.id });
        },
      }));
    }
  }

  // --- Owning up, before anyone asks: the kind do, and so do those who would rather say it themselves.
  for (const deed of sim.deeds) {
    if (deed.by !== me.id || !minds(sim, you, deed) || thinksDid(you, deed, tick) === me.id || !isSecret(sim, deed)) continue;
    const pressed = me.ownUp?.deed === deed.id && tick < me.ownUp.until;
    if (!pressed && !(me.personality.kindness >= 65 && tick - deed.tick >= TICKS_PER_GAME_HOUR)) continue;
    add(`ownup:${deed.id}`, pressed ? 62 : 44, [], () => more(me, [{ act: 'Confess', kind: 'own-up', tone: 'ashamed', content: deedClause(sim, deed) }], 'ownup', { deed: deed.id }));
  }

  // --- What a secret is worth: "Clean the sink, or I tell Mom."
  if (me.stage !== 'adult' && you.stage !== 'adult') {
    for (const deed of sim.deeds) {
      if (deed.by !== you.id || deed.priced.includes(me.id) || thinksDid(me, deed, tick) !== you.id || !isSecret(sim, deed)) continue;
      if (!(me.personality.kindness < 50 || hasQuirk(me, 'prankster') || wantsEven(me, you))) continue;
      const parent = minder(sim, you, deed);
      const dirty = chore(sim, you);
      if (!parent || !dirty) continue;
      add(`blackmail:${deed.id}`, 46, [], () => {
        const threat: Thought = {
          act: 'Threaten',
          tone: 'playful',
          content: { subject: person(you.id), verb: 'clean', object: objectRef(dirty.type.id, dirty.index) },
          reason: { subject: I(me), verb: 'tell', object: person(parent.id), time: 'future' },
        };
        return { ...more(me, [threat], 'blackmail', { deed: deed.id, object: dirty.index, who: parent.id }), said: () => void deed.priced.push(me.id) };
      });
      break;
    }
  }

  // --- Stories about people who are not here.
  const seen = new Set<string>();
  for (let i = me.recall.memories.length - 1; i >= 0; i--) {
    const memory = me.recall.memories[i]!;
    // A story heard today may be about something days old: it is skipped, and the rest are still looked at.
    if (tick - memory.tick > GOSSIP_DAYS * TICKS_PER_DAY) continue;
    if (memory.source === 'own' || memory.source === 'dream' || !memory.clause || memory.actor === null) continue;
    if (memory.actor === me.id || memory.actor === you.id || memory.target === you.id || memory.by === you.id) continue;
    if (!sayable(sim, memory.clause)) continue;
    const key = `gossip:${memory.what}@${memory.tick}`;
    // A story is told to the same person once.
    if (seen.has(key) || toldLately(me, you, key, tick, (GOSSIP_DAYS + 1) * TICKS_PER_DAY)) continue;
    seen.add(key);
    const actor = sim.characters[memory.actor];
    if (!actor) continue;
    const deed = memory.deed === undefined ? null : deedOf(sim, memory.deed);
    const telling = deed !== null && me.tellOn?.deed === deed.id && tick < me.tellOn.until;
    // Telling a parent what a brother or sister did is telling on them: not while they get along, and not once the silence is paid for.
    if (deed && minds(sim, you, deed) && !telling && (covers(sim, me, actor, you, deed) || (me.stage !== 'adult' && affinity(me, actor) >= 15 && !wantsEven(me, actor)))) continue;
    const score = (telling ? 60 : deed ? 30 : memory.source === 'witnessed' ? 26 : 22) + me.personality.extraversion / 25;
    add(key, score, [], () => {
      const story = retell(sim, me, you, memory);
      if (telling) me.tellOn = null;
      const thought: Thought = { act: 'Inform', kind: 'gossip', tone: memory.weight < -20 && deed ? 'irritated' : 'excited', content: story.clause };
      if (memory.source === 'witnessed' && story.drift === (memory.drift ?? 0)) thought.report = { by: I(me), verb: 'see' };
      return more(me, [thought], 'gossip', { memory: memory.tick, what: memory.what, clause: story.clause, who: story.who, drift: story.drift, ...(deed ? { deed: deed.id } : {}) });
    });
  }
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

/** Asked who did it: own up, deny, point at someone else, say who it was, say who was there, or shrug (section 8.5). */
function answerWho(sim: Sim, me: Character, you: Character, deed: Deed): Move {
  const tick = sim.tick;
  if (deed.by === me.id) {
    if (!lies(sim, me)) return more(me, [{ act: 'Confess', tone: 'ashamed', content: deedClause(sim, deed) }], 'who.confess', { deed: deed.id });
    const other = scapegoat(sim, me, you);
    if (other && (hasQuirk(me, 'prankster') || me.personality.kindness < 45 || wantsEven(me, other) || sim.rng.next() < 0.3)) {
      return more(me, [{ act: 'Deny', kind: 'point', content: { subject: I(me), verb: 'say' }, reason: deedClause(sim, deed, other.id) }], 'who.blame', { deed: deed.id, who: other.id, lie: true });
    }
    return more(me, [{ act: 'Deny', content: { subject: I(me), verb: 'say' } }], 'who.deny', { deed: deed.id, lie: true });
  }
  const known = thinksDid(me, deed, tick);
  const culprit = known === null ? undefined : sim.characters[known];
  if (culprit && culprit !== you && culprit !== me && !covers(sim, me, culprit, you, deed)) {
    const source = culpritBelief(me, deed)!.source;
    const thought: Thought = { act: 'Inform', content: deedClause(sim, deed, culprit.id) };
    if (source.kind === 'seen') thought.report = { by: I(me), verb: 'see' };
    else if (source.kind === 'told') thought.report = { by: person(source.by), verb: 'say' };
    return more(me, [thought], 'who.blame', { deed: deed.id, who: culprit.id });
  }
  // Nothing to say about who; but they may have seen someone about the place.
  const k = caseOf(you, deed);
  if (k && deed.room) {
    for (const other of sim.characters) {
      if (other === me || other === you || (culprit === other && covers(sim, me, other, you, deed))) continue;
      const sighting = placedAt(me, other.id, deed, k.from, k.since);
      if (!sighting || sighting.by !== undefined) continue;
      return more(me, [{ act: 'Inform', content: { subject: person(other.id), verb: 'be-in', object: roomRef(deed.room), time: 'past' } }], 'who.saw', { deed: deed.id, who: other.id, memory: sighting.tick, room: deed.room });
    }
  }
  return done(me, [short(me, 'Disagree', 'dunno')], 'who.dunno');
}

/** The culprit has owned up to the one who minds: told off, or forgiven, and the matter is closed. */
function hearConfession(sim: Sim, me: Character, you: Character, deed: Deed, accused: boolean): Move {
  // Whether they had said otherwise before comes out now.
  learnCulprit(sim, me, deed, you.id, { kind: 'told', by: you.id }, 100);
  // Whoever is in earshot has heard it too (section 8.5, overhearing).
  for (const other of hearers(sim, you)) if (other !== me && other.id !== deed.by && !other.pose.asleep) learnCulprit(sim, other, deed, you.id, { kind: 'told', by: you.id }, 100);
  sim.record('confessed', you, accused ? `${me.name} accused ${you.name} of ${deedText(sim, deed, true)}. ${you.name} owned up.` : `${you.name} owned up to ${deedText(sim, deed, true)}.`, {
    person: me.id,
    thought: { act: 'Confess', content: deedClause(sim, deed) },
  });
  if (!minds(sim, me, deed)) return done(me, [short(me, 'Agree', 'i-see')], 'confess.heard');
  tellOff(sim, me, you, deed, false);
  if (me.personality.kindness >= 70) return done(me, [short(me, 'Agree', 'forgive', 'warm')], 'confess.forgiven');
  return done(me, [{ act: 'Remind', kind: 'scold', tone: 'irritated', content: { subject: I(you), verb: 'do' } }], 'confess.scolded');
}

/** A denial heard: taken at its word, or seen through. */
function hearDenial(sim: Sim, me: Character, you: Character, deed: Deed, k: Case | null, lie: boolean): Move {
  if (k && !k.denied.includes(you.id)) k.denied.push(you.id);
  if (lie && spots(sim, me, you)) {
    if (k && !k.spotted.includes(you.id)) k.spotted.push(you.id);
    caughtLying(sim, me, you, deedText(sim, deed, true));
    return more(me, [{ act: 'Accuse', kind: 'admit', tone: 'angry', content: deedClause(sim, deed, you.id) }], 'who.pressed', { deed: deed.id });
  }
  return done(me, [short(me, 'Agree', 'i-see')], 'who.heard');
}

/**
 * The reply to a turn about a deed, a story or a threat. Returns undefined
 * when the turn is not one of these.
 */
export function intrigueReply(sim: Sim, me: Character, you: Character, last: Move): Move | null | undefined {
  const tick = sim.tick;
  const data: MoveData = last.data ?? {};
  const deed = data.deed === undefined ? null : deedOf(sim, data.deed);
  switch (last.topic) {
    // --- Asked around.
    case 'who':
      return deed ? answerWho(sim, me, you, deed) : null;
    case 'who.confess':
    case 'ownup':
      if (!deed) return null;
      if (you.ownUp?.deed === deed.id) you.ownUp = null;
      return hearConfession(sim, me, you, deed, false);
    case 'who.deny':
      return deed ? hearDenial(sim, me, you, deed, caseOf(me, deed), data.lie === true) : null;
    case 'who.pressed': {
      // Seen through: the weak-willed and the kind give in; the rest dig in.
      if (!deed) return null;
      if (deed.by === me.id && (me.attributes.willpower <= 5 || me.personality.kindness >= 50)) {
        return more(me, [{ act: 'Confess', tone: 'ashamed', content: deedClause(sim, deed) }], 'who.confess', { deed: deed.id });
      }
      return done(me, [short(me, 'Disagree', 'not-true', 'angry')], 'who.stuck');
    }
    case 'who.blame': {
      if (!deed || data.who === undefined) return null;
      const k = caseOf(me, deed);
      if (data.lie) {
        if (k && !k.denied.includes(you.id)) k.denied.push(you.id);
        if (spots(sim, me, you)) {
          if (k && !k.spotted.includes(you.id)) k.spotted.push(you.id);
          caughtLying(sim, me, you, deedText(sim, deed, true));
          return more(me, [{ act: 'Accuse', kind: 'admit', tone: 'angry', content: deedClause(sim, deed, you.id) }], 'who.pressed', { deed: deed.id });
        }
      }
      // Nobody is told that they did it themselves.
      if (data.who === me.id) return done(me, [short(me, 'Disagree', 'not-true', 'angry')], 'who.absurd');
      const confidence = data.lie ? plausibility(me, you) : Math.min(CERTAIN - 5, trustIn(me, you) + (last.thoughts[0]?.report?.verb === 'see' ? 10 : 0));
      const believed = learnCulprit(sim, me, deed, data.who, { kind: 'told', by: you.id }, confidence);
      return done(me, [believed ? short(me, 'Agree', 'i-see') : short(me, 'Disagree', 'doubt')], 'who.heard');
    }
    case 'who.saw':
      if (data.who !== undefined && data.room && data.memory !== undefined) hearSighting(me, data.who, { tick: data.memory, room: data.room }, you.id);
      return done(me, [short(me, 'Agree', 'i-see')], 'who.heard');

    // --- Accused.
    case 'accuse': {
      if (!deed) return null;
      if (deed.by === me.id) {
        if (me.personality.kindness >= 45 || me.attributes.willpower < 5 || !lies(sim, me)) {
          return more(me, [{ act: 'Confess', tone: 'ashamed', content: deedClause(sim, deed) }, { act: 'Apologise', tone: 'ashamed', content: { subject: I(me), verb: 'apologise-to', object: I(you) } }], 'accuse.confess', { deed: deed.id });
        }
        return more(me, [{ act: 'Deny', tone: 'angry', content: { subject: I(me), verb: 'say' } }], 'accuse.deny', { deed: deed.id, lie: true });
      }
      const known = thinksDid(me, deed, tick);
      const culprit = known === null ? undefined : sim.characters[known];
      const thought: Thought = { act: 'Deny', tone: 'angry', content: { subject: I(me), verb: 'say' } };
      if (culprit && culprit !== me && culprit !== you && !covers(sim, me, culprit, you, deed)) {
        thought.kind = 'blame';
        thought.reason = deedClause(sim, deed, culprit.id);
        return more(me, [thought], 'accuse.innocent', { deed: deed.id, who: culprit.id });
      }
      return more(me, [thought], 'accuse.innocent', { deed: deed.id });
    }
    case 'accuse.confess':
      return deed ? hearConfession(sim, me, you, deed, true) : null;
    case 'accuse.deny': {
      // They did it, and say they did not: the accuser goes by what adds up, not by the denial.
      if (!deed) return null;
      const k = caseOf(me, deed);
      if (k && !k.denied.includes(you.id)) k.denied.push(you.id);
      const saw = spots(sim, me, you);
      if (saw && k && !k.spotted.includes(you.id)) k.spotted.push(you.id);
      me.cases = me.cases.filter((other) => other !== k);
      learnCulprit(sim, me, deed, you.id, { kind: 'guess' }, HUNCH);
      sim.record('accused', me, `${me.name} accused ${you.name} of ${deedText(sim, deed, true)}. ${you.name} denied it.`, { person: you.id, thought: { act: 'Accuse', content: deedClause(sim, deed, you.id) } });
      tellOff(sim, me, you, deed, saw);
      return done(me, [short(me, 'Disagree', 'not-believe', 'cold')], 'accuse.stands');
    }
    case 'accuse.innocent': {
      if (!deed) return null;
      const k = caseOf(me, deed);
      const other = data.who === undefined ? undefined : sim.characters[data.who];
      // They name someone else: believed, if they are trusted more than whatever pointed at them.
      if (other && other !== me && learnCulprit(sim, me, deed, other.id, { kind: 'told', by: you.id }, Math.min(CERTAIN - 5, trustIn(me, you)))) {
        sim.record('accused', me, `${me.name} accused ${you.name} of ${deedText(sim, deed, true)}. ${you.name} said it was ${other.name}.`, { person: you.id, thought: { act: 'Accuse', content: deedClause(sim, deed, you.id) } });
        return done(me, [short(me, 'Disagree', 'doubt')], 'accuse.turned');
      }
      // Not much to go on, and they have never given cause to doubt them: taken at their word.
      if (suspicion(sim, me, deed, you) < 55 && trustIn(me, you) >= 60) {
        if (k && !k.denied.includes(you.id)) k.denied.push(you.id);
        bond(you, me, -2, 0);
        sim.record('accused', me, `${me.name} accused ${you.name} of ${deedText(sim, deed, true)}. ${you.name} denied it, and ${me.name} took ${you.sex === 'f' ? 'her' : 'his'} word for it.`, {
          person: you.id,
          thought: { act: 'Accuse', content: deedClause(sim, deed, you.id) },
        });
        return done(me, [short(me, 'Agree', 'i-see')], 'accuse.cleared');
      }
      // Accused of what they did not do: that is a wrong done to them. The accuser goes on believing it.
      me.cases = me.cases.filter((c) => c !== k);
      learnCulprit(sim, me, deed, you.id, { kind: 'guess' }, HUNCH);
      const text = `${me.name} accused ${you.name} of ${deedText(sim, deed, true)}. Wrongly: it was ${sim.characters[deed.by]!.name}.`;
      experience(sim, you, 'accused', me.id, you.id, -30, text, true);
      bond(you, me, -5, 0);
      addStress(sim, you, 8);
      const relation = you.relations[me.id];
      if (relation) relation.trust = Math.max(0, relation.trust - 8);
      sim.record('accused', me, text, { person: you.id, thought: { act: 'Accuse', content: deedClause(sim, deed, you.id) } });
      return done(me, [short(me, 'Disagree', 'not-believe', 'cold')], 'accuse.stands');
    }

    // --- A story about someone else: known better, taken in, laughed at.
    case 'gossip': {
      if (data.memory === undefined || data.what === undefined || data.who === undefined || !data.clause) return null;
      // Their own secret, told wrong: they let it stand. Nobody owns up to put a story right.
      if (deed && deed.by === me.id && data.who !== me.id && isSecret(sim, deed)) return done(me, [short(me, 'Agree', 'i-see')], 'gossip.let-stand');
      const own = me.recall.memories.find((m) => m.tick === data.memory && m.what === data.what && m.source !== 'told' && m.clause);
      const seen = deed && culpritBelief(me, deed)?.source.kind === 'seen' ? thinksDid(me, deed, tick) : null;
      const actor = own?.actor ?? seen;
      if (actor !== null && actor !== undefined) {
        const truth: Clause = own?.clause ? { ...own.clause, time: 'past' } : deedClause(sim, deed!, actor);
        const same = actor === data.who && sameRef(truth.object, data.clause.object) && (truth.how ?? []).join() === (data.clause.how ?? []).join();
        if (same) return done(me, [short(me, 'Agree', 'know')], 'gossip.known');
        // They were there, and it was not like that. What they did themselves needs no "I saw it".
        const correction: Thought = { act: 'Disagree', content: truth };
        if (actor !== me.id) correction.report = { by: I(me), verb: 'see' };
        return more(me, [correction], 'gossip.correct', { ...data, clause: truth, who: actor });
      }
      // Heard before, and the same way: no news.
      const heard = me.recall.memories.find((m) => m.tick === data.memory && m.what === data.what && m.source === 'told' && m.clause);
      if (heard && heard.actor === data.who) return done(me, [short(me, 'Agree', 'know')], 'gossip.known');
      const text = quote(sim, you, me);
      const weight = data.what === 'lied' || data.what === 'accused' ? -22 : -10;
      if (heard) {
        // Another version of what they had heard: the newer one is kept.
        heard.actor = data.who;
        heard.clause = data.clause;
        heard.by = you.id;
        heard.drift = data.drift ?? 0;
      } else {
        remember(
          me.recall,
          { tick: data.memory, what: data.what, actor: data.who, target: null, where: null, weight, source: 'told', by: you.id, clause: data.clause, light: true, drift: data.drift ?? 0, ...(deed ? { deed: deed.id } : {}) },
          me.id,
        );
      }
      let believed = true;
      if (deed && data.who !== me.id) believed = learnCulprit(sim, me, deed, data.who, { kind: 'told', by: you.id }, Math.min(CERTAIN - 5, trustIn(me, you)));
      const about = sim.characters[data.who];
      sim.record('gossip', you, `${you.name} told ${me.name}${text ? `: "${text}"` : ` about ${about?.name ?? 'someone'}`}${(data.drift ?? 0) > 0 ? ' The story has changed in the telling.' : ''}`, {
        person: me.id,
        thought: { act: 'Inform', content: data.clause },
      });
      if (data.who === me.id) return done(me, [short(me, 'Disagree', 'not-true', 'angry')], 'gossip.denied');
      if (!believed || trustIn(me, you) < 40) return done(me, [short(me, 'Disagree', 'doubt')], 'gossip.doubt');
      if (deed && minds(sim, me, deed)) return done(me, [short(me, 'Agree', 'i-see', 'irritated')], 'gossip.noted');
      if (me.personality.playfulness >= 60) return done(me, [short(me, 'Agree', 'laugh', 'playful')], 'gossip.laugh');
      return done(me, [short(me, 'Agree', me.personality.kindness >= 60 ? 'oh-no' : 'i-see')], 'gossip.heard');
    }
    case 'gossip.correct': {
      // The teller is put right, and tells it right from now on.
      const mine = me.recall.memories.find((m) => m.tick === data.memory && m.what === data.what);
      if (mine && data.clause && data.who !== undefined) {
        mine.clause = data.clause;
        mine.actor = data.who;
        mine.drift = 0;
      }
      if (deed && data.who !== undefined && data.who !== me.id) learnCulprit(sim, me, deed, data.who, { kind: 'told', by: you.id }, Math.min(CERTAIN - 5, trustIn(me, you) + 10));
      return done(me, [short(me, 'Agree', 'yield')], 'gossip.corrected');
    }

    // --- The price of silence.
    case 'blackmail': {
      if (!deed || data.object === undefined) return null;
      const object = sim.world.objects[data.object]!;
      const what = `clean ${the(lowerFirst(object.type.name))}`;
      const hold = `or ${you.sex === 'f' ? 'she' : 'he'} would tell on ${me.sex === 'f' ? 'her' : 'him'} for ${deedText(sim, deed, true)}`;
      // The kind would rather say it themselves; the strong-willed call the bluff; the rest pay.
      const refuses = me.personality.kindness >= 60 || me.attributes.willpower > 6 || me.stress >= 70;
      wronged(sim, me, you, 'blackmail', -25, `${you.name} ${refuses ? 'tried to make' : 'made'} ${me.name} ${what}, ${hold}.`);
      if (me.personality.kindness >= 60) {
        me.ownUp = { deed: deed.id, until: tick + 6 * TICKS_PER_GAME_HOUR };
        sim.record('blackmail', you, `${you.name} tried to make ${me.name} ${what}, ${hold}. ${me.name} would rather own up.`, { person: me.id });
        return done(me, [{ act: 'Refuse', tone: 'cold', content: { subject: I(me), verb: 'do' } }], 'blackmail.refused', { ends: true });
      }
      if (me.attributes.willpower > 6 || me.stress >= 70) {
        you.tellOn = { deed: deed.id, until: tick + TICKS_PER_DAY };
        sim.record('blackmail', you, `${you.name} tried to make ${me.name} ${what}, ${hold}. ${me.name} would not.`, { person: me.id });
        return done(me, [{ act: 'Refuse', tone: 'angry', content: { subject: I(me), verb: 'do' } }], 'blackmail.refused', { ends: true });
      }
      sim.deals.push({ id: sim.dealCount++, by: me.id, to: you.id, what: 'hush', object: object.index, deed: deed.id, made: tick, due: tick + HUSH_DUE });
      me.intent = { object: object.index, action: CLEAN.id, until: tick + 60 * TICKS_PER_GAME_MINUTE };
      addStress(sim, me, 6);
      bond(me, you, -4, 0);
      sim.record('blackmail', you, `${you.name} made ${me.name} ${what}, ${hold}.`, { person: me.id });
      return done(me, [short(me, 'Agree', 'give-in', 'cold')], 'blackmail.paid', { ends: true });
    }

    default:
      return undefined;
  }
}

// ---------------------------------------------------------------------------
// The homework that was "already done"
// ---------------------------------------------------------------------------

/**
 * In the evening, a parent who was told the homework was done may look in the
 * schoolbag (section 8.5): a lie found out costs Trust, and is not forgotten.
 */
export function checkHomework(sim: Sim): void {
  for (const child of sim.characters) {
    if (child.homework !== 'due' || child.away) continue;
    const subject = homeworkSubject(child.id);
    for (const parent of sim.characters) {
      if (child.relations[parent.id]?.role !== 'parent' || parent.pose.asleep || parent.away) continue;
      const belief = findBelief(parent.beliefs, subject, 'homework');
      if (!belief || belief.object !== 'done' || belief.source.kind !== 'told' || belief.source.by !== child.id) continue;
      if (sim.rng.next() >= parent.attributes.perception * 0.08) continue;
      learn(parent.beliefs, { subject, relation: 'homework', object: 'due', confidence: 100, source: SEEN, tick: sim.tick }, sim.tick);
      caughtLying(sim, parent, child, 'the homework');
    }
  }
}
