/**
 * lib/game/field/engine.ts
 *
 * Pure rules engine for the CardClash field duel (ساحة المواجهة).
 * No React / React Native imports — fully testable and reusable by the
 * screen, the bot, and (later) the online/LAN layers.
 *
 * Rules implemented (classic dueling structure, CardClash wording):
 * - Each side: Deck, Hand, Graveyard, 8000 Life Points.
 * - Attack zone: 5 slots. Support zone: 5 slots (set traps live here).
 * - Phases per turn: Draw → Main → Battle → End.
 * - Main phase: one normal summon per turn (face-up, attack or defense
 *   position), set traps face-down, activate ability cards.
 * - A card cannot change position the turn it is summoned, and at most
 *   once per turn.
 * - Battle phase: each attack-position card may attack once per turn.
 *   The first player cannot attack on turn 1.
 * - Direct attack only when the opponent's attack zone is empty.
 * - Combat math:
 *   vs attack position: ATK vs ATK — loser is destroyed; the loser's
 *     controller takes the difference as LP damage; a tie destroys both
 *     with no LP damage.
 *   vs defense position: ATK vs DEF — ATK > DEF destroys the defender with
 *     no LP damage; ATK < DEF destroys nothing and the attacker's
 *     controller takes the difference; a tie does nothing.
 * - Set traps auto-trigger on the opponent's attack declaration
 *   (skeleton simplification: first matching trap in slot order fires,
 *   one trap per attack).
 * - Win: opponent LP reaches 0, or a player must draw from an empty deck.
 *
 * Actions are applied with applyAction(); illegal actions are a no-op
 * that returns the SAME state reference. getLegalActions() enumerates
 * what the active side may do right now (used by UI, bot and tests).
 */

import { getFieldCardDef, PLACEHOLDER_DECK_DEF_IDS } from './placeholder-cards';
import {
  FIELD_ZONE_SIZE,
  STARTING_HAND_SIZE,
  STARTING_LIFE_POINTS,
  type DuelState,
  type FieldAction,
  type FieldCardInstance,
  type FieldSideId,
  type FieldSideState,
} from './types';

export function otherSide(side: FieldSideId): FieldSideId {
  return side === 'player' ? 'opponent' : 'player';
}

export function sideLabel(side: FieldSideId): string {
  return side === 'player' ? 'اللاعب' : 'الخصم';
}

export function effectiveAtk(card: FieldCardInstance): number {
  return getFieldCardDef(card.defId).atk + card.atkBoost;
}

export function effectiveDef(card: FieldCardInstance): number {
  return getFieldCardDef(card.defId).def;
}

/** Deterministic RNG so duels/tests are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeInstance(uid: number, defId: string): FieldCardInstance {
  return {
    uid,
    defId,
    position: 'attack',
    faceDown: false,
    hasAttacked: false,
    summonedThisTurn: false,
    positionChangedThisTurn: false,
    atkBoost: 0,
  };
}

function emptySide(): FieldSideState {
  return {
    lifePoints: STARTING_LIFE_POINTS,
    deck: [],
    hand: [],
    graveyard: [],
    attackZone: Array<FieldCardInstance | null>(FIELD_ZONE_SIZE).fill(null),
    supportZone: Array<FieldCardInstance | null>(FIELD_ZONE_SIZE).fill(null),
  };
}

export interface CreateDuelOptions {
  seed?: number;
  /**
   * Explicit deck recipes (def ids, deck[0] = top). When provided they are
   * used as-is WITHOUT shuffling — mainly for tests and scripted duels.
   */
  playerDeckDefIds?: string[];
  opponentDeckDefIds?: string[];
}

export function createDuel(options: CreateDuelOptions = {}): DuelState {
  const rng = mulberry32(options.seed ?? 1);
  let nextUid = 1;

  const buildDeck = (defIds: string[] | undefined, shuffle: boolean): FieldCardInstance[] => {
    const ids = defIds ?? PLACEHOLDER_DECK_DEF_IDS;
    const cards = ids.map((defId) => makeInstance(nextUid++, defId));
    if (shuffle) {
      for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
      }
    }
    return cards;
  };

  const player = emptySide();
  const opponent = emptySide();
  player.deck = buildDeck(options.playerDeckDefIds, !options.playerDeckDefIds);
  opponent.deck = buildDeck(options.opponentDeckDefIds, !options.opponentDeckDefIds);

  for (let i = 0; i < STARTING_HAND_SIZE; i++) {
    const p = player.deck.shift();
    if (p) player.hand.push(p);
    const o = opponent.deck.shift();
    if (o) opponent.hand.push(o);
  }

  return {
    sides: { player, opponent },
    activeSide: 'player',
    phase: 'draw',
    turn: 1,
    normalSummonUsed: false,
    winner: null,
    endReason: null,
    log: ['بدأت المواجهة في الساحة. دور اللاعب — مرحلة السحب.'],
    nextUid,
  };
}

function cloneInstance(card: FieldCardInstance): FieldCardInstance {
  return { ...card };
}

function cloneSide(side: FieldSideState): FieldSideState {
  return {
    lifePoints: side.lifePoints,
    deck: side.deck.map(cloneInstance),
    hand: side.hand.map(cloneInstance),
    graveyard: side.graveyard.map(cloneInstance),
    attackZone: side.attackZone.map((c) => (c ? cloneInstance(c) : null)),
    supportZone: side.supportZone.map((c) => (c ? cloneInstance(c) : null)),
  };
}

export function cloneDuel(state: DuelState): DuelState {
  return {
    ...state,
    sides: {
      player: cloneSide(state.sides.player),
      opponent: cloneSide(state.sides.opponent),
    },
    log: [...state.log],
  };
}

function pushLog(state: DuelState, line: string): void {
  state.log.push(line);
}

/** Draws one card for `side`. Returns false when the deck is empty (deck-out loss applied). */
function drawOne(state: DuelState, side: FieldSideId): boolean {
  const s = state.sides[side];
  const card = s.deck.shift();
  if (!card) {
    state.winner = otherSide(side);
    state.endReason = 'deckOut';
    pushLog(state, `${sideLabel(side)} لا يستطيع السحب — المجموعة فارغة. انتهت المواجهة.`);
    return false;
  }
  s.hand.push(card);
  return true;
}

function checkLifePointWinner(state: DuelState): void {
  const p = state.sides.player.lifePoints;
  const o = state.sides.opponent.lifePoints;
  if (p <= 0 && o <= 0) {
    // Not reachable with current combat math; guard anyway.
    state.winner = state.activeSide === 'player' ? 'opponent' : 'player';
    state.endReason = 'lifePoints';
  } else if (p <= 0) {
    state.winner = 'opponent';
    state.endReason = 'lifePoints';
  } else if (o <= 0) {
    state.winner = 'player';
    state.endReason = 'lifePoints';
  }
  if (state.winner) {
    pushLog(state, `انتهت المواجهة — الفائز: ${sideLabel(state.winner)}.`);
  }
}

function firstFreeSlot(zone: (FieldCardInstance | null)[]): number {
  return zone.findIndex((c) => c === null);
}

function sendAttackCardToGraveyard(
  state: DuelState,
  owner: FieldSideId,
  zoneIndex: number,
): FieldCardInstance | null {
  const side = state.sides[owner];
  const card = side.attackZone[zoneIndex];
  if (!card) return null;
  side.attackZone[zoneIndex] = null;
  side.graveyard.push(card);
  return card;
}

// ---------------------------------------------------------------------------
// Legality
// ---------------------------------------------------------------------------

function isLegal(state: DuelState, action: FieldAction): boolean {
  if (state.winner) return false;
  const me = state.sides[state.activeSide];
  const foe = state.sides[otherSide(state.activeSide)];

  switch (action.type) {
    case 'ADVANCE_PHASE':
      return true;

    case 'SUMMON': {
      if (state.phase !== 'main' || state.normalSummonUsed) return false;
      const card = me.hand[action.handIndex];
      if (!card || getFieldCardDef(card.defId).kind !== 'attack') return false;
      return firstFreeSlot(me.attackZone) >= 0;
    }

    case 'SET_TRAP': {
      if (state.phase !== 'main') return false;
      const card = me.hand[action.handIndex];
      if (!card || getFieldCardDef(card.defId).kind !== 'trap') return false;
      return firstFreeSlot(me.supportZone) >= 0;
    }

    case 'PLAY_ABILITY': {
      if (state.phase !== 'main') return false;
      const card = me.hand[action.handIndex];
      if (!card) return false;
      const def = getFieldCardDef(card.defId);
      if (def.kind !== 'ability') return false;
      if (def.effectId === 'boostAtk500') {
        if (action.targetZoneIndex === undefined) return false;
        return me.attackZone[action.targetZoneIndex] != null;
      }
      if (def.effectId === 'drawCard') return true;
      return false;
    }

    case 'CHANGE_POSITION': {
      if (state.phase !== 'main') return false;
      const card = me.attackZone[action.zoneIndex];
      if (!card) return false;
      return !card.summonedThisTurn && !card.positionChangedThisTurn;
    }

    case 'DECLARE_ATTACK': {
      if (state.phase !== 'battle') return false;
      if (state.turn === 1) return false; // first player cannot attack on turn 1
      const attacker = me.attackZone[action.attackerIndex];
      if (!attacker || attacker.position !== 'attack' || attacker.hasAttacked) return false;
      if (action.targetIndex === null) {
        // Direct attack requires an empty opposing attack zone.
        return foe.attackZone.every((c) => c === null);
      }
      return foe.attackZone[action.targetIndex] != null;
    }

    default:
      return false;
  }
}

export function getLegalActions(state: DuelState, side: FieldSideId): FieldAction[] {
  if (state.winner || side !== state.activeSide) return [];
  const actions: FieldAction[] = [];
  const probe = (action: FieldAction) => {
    if (isLegal(state, action)) actions.push(action);
  };

  probe({ type: 'ADVANCE_PHASE' });

  const me = state.sides[side];
  if (state.phase === 'main') {
    me.hand.forEach((card, handIndex) => {
      const def = getFieldCardDef(card.defId);
      if (def.kind === 'attack') {
        probe({ type: 'SUMMON', handIndex, position: 'attack' });
        probe({ type: 'SUMMON', handIndex, position: 'defense' });
      } else if (def.kind === 'trap') {
        probe({ type: 'SET_TRAP', handIndex });
      } else if (def.kind === 'ability') {
        if (def.effectId === 'drawCard') {
          probe({ type: 'PLAY_ABILITY', handIndex });
        } else if (def.effectId === 'boostAtk500') {
          me.attackZone.forEach((target, targetZoneIndex) => {
            if (target) probe({ type: 'PLAY_ABILITY', handIndex, targetZoneIndex });
          });
        }
      }
    });
    me.attackZone.forEach((card, zoneIndex) => {
      if (card) probe({ type: 'CHANGE_POSITION', zoneIndex });
    });
  }

  if (state.phase === 'battle') {
    const foe = state.sides[otherSide(side)];
    me.attackZone.forEach((card, attackerIndex) => {
      if (!card) return;
      foe.attackZone.forEach((target, targetIndex) => {
        if (target) probe({ type: 'DECLARE_ATTACK', attackerIndex, targetIndex });
      });
      probe({ type: 'DECLARE_ATTACK', attackerIndex, targetIndex: null });
    });
  }

  return actions;
}

// ---------------------------------------------------------------------------
// Action application
// ---------------------------------------------------------------------------

function applyAdvancePhase(state: DuelState): void {
  const me = state.activeSide;
  switch (state.phase) {
    case 'draw':
      state.phase = 'main';
      pushLog(state, `${sideLabel(me)}: المرحلة الرئيسية.`);
      break;
    case 'main':
      state.phase = 'battle';
      pushLog(state, `${sideLabel(me)}: مرحلة المعركة.`);
      break;
    case 'battle':
      state.phase = 'end';
      pushLog(state, `${sideLabel(me)}: مرحلة الإنهاء.`);
      break;
    case 'end': {
      const next = otherSide(me);
      state.activeSide = next;
      state.turn += 1;
      state.phase = 'draw';
      state.normalSummonUsed = false;
      const nextSide = state.sides[next];
      for (const zone of [nextSide.attackZone, nextSide.supportZone]) {
        for (const card of zone) {
          if (card) {
            card.hasAttacked = false;
            card.summonedThisTurn = false;
            card.positionChangedThisTurn = false;
          }
        }
      }
      pushLog(state, `دور ${sideLabel(next)} — مرحلة السحب.`);
      drawOne(state, next);
      break;
    }
  }
}

function applyDeclareAttack(
  state: DuelState,
  action: Extract<FieldAction, { type: 'DECLARE_ATTACK' }>,
): void {
  const atkSideId = state.activeSide;
  const defSideId = otherSide(atkSideId);
  const atkSide = state.sides[atkSideId];
  const defSide = state.sides[defSideId];
  const attacker = atkSide.attackZone[action.attackerIndex];
  if (!attacker) return;
  const attackerName = getFieldCardDef(attacker.defId).name;

  // --- Trap trigger: first matching face-down trap in slot order fires. ---
  const trapIndex = defSide.supportZone.findIndex((c) => {
    if (!c || !c.faceDown) return false;
    const effect = getFieldCardDef(c.defId).effectId;
    return effect === 'destroyAttacker' || effect === 'negateAttack';
  });
  if (trapIndex >= 0) {
    const trap = defSide.supportZone[trapIndex];
    if (trap) {
      defSide.supportZone[trapIndex] = null;
      defSide.graveyard.push(trap);
      const trapDef = getFieldCardDef(trap.defId);
      if (trapDef.effectId === 'negateAttack') {
        attacker.hasAttacked = true;
        pushLog(state, `فخ ${sideLabel(defSideId)} «${trapDef.name}» ألغى هجوم «${attackerName}».`);
        return;
      }
      // destroyAttacker
      sendAttackCardToGraveyard(state, atkSideId, action.attackerIndex);
      pushLog(state, `فخ ${sideLabel(defSideId)} «${trapDef.name}» دمّر المهاجم «${attackerName}».`);
      return;
    }
  }

  attacker.hasAttacked = true;

  // --- Direct attack ---
  if (action.targetIndex === null) {
    const dmg = effectiveAtk(attacker);
    defSide.lifePoints -= dmg;
    pushLog(state, `هجوم مباشر من «${attackerName}» — ${sideLabel(defSideId)} يخسر ${dmg} نقطة حياة.`);
    checkLifePointWinner(state);
    return;
  }

  const target = defSide.attackZone[action.targetIndex];
  if (!target) return;
  const targetName = getFieldCardDef(target.defId).name;
  const atkValue = effectiveAtk(attacker);

  if (target.position === 'attack') {
    const defValue = effectiveAtk(target);
    if (atkValue > defValue) {
      sendAttackCardToGraveyard(state, defSideId, action.targetIndex);
      const dmg = atkValue - defValue;
      defSide.lifePoints -= dmg;
      pushLog(state, `«${attackerName}» دمّر «${targetName}» — ${sideLabel(defSideId)} يخسر ${dmg} نقطة حياة.`);
    } else if (atkValue < defValue) {
      sendAttackCardToGraveyard(state, atkSideId, action.attackerIndex);
      const dmg = defValue - atkValue;
      atkSide.lifePoints -= dmg;
      pushLog(state, `«${targetName}» صمد ودمّر «${attackerName}» — ${sideLabel(atkSideId)} يخسر ${dmg} نقطة حياة.`);
    } else {
      sendAttackCardToGraveyard(state, defSideId, action.targetIndex);
      sendAttackCardToGraveyard(state, atkSideId, action.attackerIndex);
      pushLog(state, `تعادلت القوتان — دُمّرت «${attackerName}» و«${targetName}» معًا.`);
    }
  } else {
    const defValue = effectiveDef(target);
    if (atkValue > defValue) {
      sendAttackCardToGraveyard(state, defSideId, action.targetIndex);
      pushLog(state, `«${attackerName}» دمّر «${targetName}» المدافع — لا ضرر على نقاط الحياة.`);
    } else if (atkValue < defValue) {
      const dmg = defValue - atkValue;
      atkSide.lifePoints -= dmg;
      pushLog(state, `دفاع «${targetName}» أقوى — ${sideLabel(atkSideId)} يخسر ${dmg} نقطة حياة.`);
    } else {
      pushLog(state, `«${attackerName}» هاجم «${targetName}» المدافع — تعادل، لا شيء يحدث.`);
    }
  }
  checkLifePointWinner(state);
}

export function applyAction(state: DuelState, action: FieldAction): DuelState {
  if (!isLegal(state, action)) return state;
  const next = cloneDuel(state);
  const me = next.sides[next.activeSide];

  switch (action.type) {
    case 'ADVANCE_PHASE':
      applyAdvancePhase(next);
      break;

    case 'SUMMON': {
      const slot = firstFreeSlot(me.attackZone);
      const [card] = me.hand.splice(action.handIndex, 1);
      card.position = action.position;
      card.faceDown = false;
      card.summonedThisTurn = true;
      me.attackZone[slot] = card;
      next.normalSummonUsed = true;
      pushLog(
        next,
        `${sideLabel(next.activeSide)} استدعى «${getFieldCardDef(card.defId).name}» بوضع ${
          action.position === 'attack' ? 'الهجوم' : 'الدفاع'
        }.`,
      );
      break;
    }

    case 'SET_TRAP': {
      const slot = firstFreeSlot(me.supportZone);
      const [card] = me.hand.splice(action.handIndex, 1);
      card.faceDown = true;
      me.supportZone[slot] = card;
      pushLog(next, `${sideLabel(next.activeSide)} نصب بطاقة مقلوبة في منطقة الدعم.`);
      break;
    }

    case 'PLAY_ABILITY': {
      const [card] = me.hand.splice(action.handIndex, 1);
      const def = getFieldCardDef(card.defId);
      me.graveyard.push(card);
      if (def.effectId === 'drawCard') {
        pushLog(next, `${sideLabel(next.activeSide)} فعّل «${def.name}» وسحب بطاقة.`);
        drawOne(next, next.activeSide);
      } else if (def.effectId === 'boostAtk500' && action.targetZoneIndex !== undefined) {
        const target = me.attackZone[action.targetZoneIndex];
        if (target) {
          target.atkBoost += 500;
          pushLog(
            next,
            `${sideLabel(next.activeSide)} فعّل «${def.name}» — +500 هجوم لـ«${getFieldCardDef(target.defId).name}».`,
          );
        }
      }
      break;
    }

    case 'CHANGE_POSITION': {
      const card = me.attackZone[action.zoneIndex];
      if (card) {
        card.position = card.position === 'attack' ? 'defense' : 'attack';
        card.positionChangedThisTurn = true;
        pushLog(
          next,
          `${sideLabel(next.activeSide)} بدّل وضعية «${getFieldCardDef(card.defId).name}» إلى ${
            card.position === 'attack' ? 'الهجوم' : 'الدفاع'
          }.`,
        );
      }
      break;
    }

    case 'DECLARE_ATTACK':
      applyDeclareAttack(next, action);
      break;
  }

  return next;
}
