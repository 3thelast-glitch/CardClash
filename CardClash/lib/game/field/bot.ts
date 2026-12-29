/**
 * lib/game/field/bot.ts
 *
 * Simple legal bot for the field-duel skeleton. It only ever picks actions
 * from the engine's own getLegalActions(), so it cannot break the rules.
 * Heuristics are deliberately basic (this is a structure placeholder, not
 * the final AI): summon the strongest battler, set every trap, use the
 * draw ability, boost the strongest attacker, attack only favourable or
 * direct targets.
 */

import {
  applyAction,
  effectiveAtk,
  getLegalActions,
  otherSide,
} from './engine';
import { getFieldCardDef } from './placeholder-cards';
import type { DuelState, FieldAction, FieldSideId } from './types';

function actionsOfType<T extends FieldAction['type']>(
  actions: FieldAction[],
  type: T,
): Extract<FieldAction, { type: T }>[] {
  return actions.filter((a): a is Extract<FieldAction, { type: T }> => a.type === type);
}

/** Chooses the bot's next single action, or null when its turn is over. */
export function chooseBotAction(state: DuelState, side: FieldSideId): FieldAction | null {
  if (state.winner || state.activeSide !== side) return null;
  const legal = getLegalActions(state, side);
  const me = state.sides[side];
  const foe = state.sides[otherSide(side)];
  const advance = actionsOfType(legal, 'ADVANCE_PHASE')[0];

  if (state.phase === 'draw' || state.phase === 'end') {
    return advance ?? null;
  }

  if (state.phase === 'main') {
    // 1) Draw ability first (more options).
    const draws = actionsOfType(legal, 'PLAY_ABILITY').filter(
      (a) => getFieldCardDef(me.hand[a.handIndex].defId).effectId === 'drawCard',
    );
    if (draws.length > 0) return draws[0];

    // 2) Summon the strongest attack card in hand.
    const summons = actionsOfType(legal, 'SUMMON');
    if (summons.length > 0) {
      let best: (typeof summons)[number] | null = null;
      let bestAtk = -1;
      for (const s of summons) {
        if (s.position !== 'attack') continue;
        const atk = getFieldCardDef(me.hand[s.handIndex].defId).atk;
        if (atk > bestAtk) {
          bestAtk = atk;
          best = s;
        }
      }
      if (best) {
        // Defensive summon when the card is a wall and the foe threatens more.
        const foeMaxAtk = Math.max(
          0,
          ...foe.attackZone.map((c) => (c ? effectiveAtk(c) : 0)),
        );
        const def = getFieldCardDef(me.hand[best.handIndex].defId);
        if (def.def > def.atk && def.def >= foeMaxAtk && foeMaxAtk > def.atk) {
          const defenseSummon = summons.find(
            (s) => s.handIndex === best!.handIndex && s.position === 'defense',
          );
          if (defenseSummon) return defenseSummon;
        }
        return best;
      }
    }

    // 3) Set every trap.
    const sets = actionsOfType(legal, 'SET_TRAP');
    if (sets.length > 0) return sets[0];

    // 4) Boost the strongest own attacker.
    const boosts = actionsOfType(legal, 'PLAY_ABILITY').filter(
      (a) => getFieldCardDef(me.hand[a.handIndex].defId).effectId === 'boostAtk500',
    );
    if (boosts.length > 0) {
      let bestBoost: (typeof boosts)[number] | null = null;
      let bestAtk = -1;
      for (const b of boosts) {
        const target = me.attackZone[b.targetZoneIndex ?? -1];
        if (target && effectiveAtk(target) > bestAtk) {
          bestAtk = effectiveAtk(target);
          bestBoost = b;
        }
      }
      if (bestBoost) return bestBoost;
    }

    // 5) Flip a strong defense-position card to attack for the battle phase.
    const flips = actionsOfType(legal, 'CHANGE_POSITION').filter((a) => {
      const card = me.attackZone[a.zoneIndex];
      return card && card.position === 'defense' && effectiveAtk(card) >= 1700;
    });
    if (flips.length > 0) return flips[0];

    return advance ?? null;
  }

  if (state.phase === 'battle') {
    const attacks = actionsOfType(legal, 'DECLARE_ATTACK');
    // Prefer direct attacks.
    const direct = attacks.find((a) => a.targetIndex === null);
    if (direct) return direct;
    // Otherwise take the most favourable trade: destroy a target while surviving.
    let best: (typeof attacks)[number] | null = null;
    let bestGain = 0;
    for (const a of attacks) {
      if (a.targetIndex === null) continue;
      const attacker = me.attackZone[a.attackerIndex];
      const target = foe.attackZone[a.targetIndex];
      if (!attacker || !target) continue;
      const myAtk = effectiveAtk(attacker);
      if (target.position === 'attack') {
        const gain = myAtk - effectiveAtk(target);
        if (gain > bestGain) {
          bestGain = gain;
          best = a;
        }
      } else if (myAtk > getFieldCardDef(target.defId).def) {
        // Destroying a defender is worth a small positive gain.
        if (bestGain < 1) {
          bestGain = 1;
          best = a;
        }
      }
    }
    if (best) return best;
    return advance ?? null;
  }

  return advance ?? null;
}

/**
 * Plays the bot's whole turn (from whatever phase the turn is in) and
 * returns the state after the turn has passed to the other side.
 */
export function runBotTurn(state: DuelState): DuelState {
  let current = state;
  const botSide = state.activeSide;
  let guard = 0;
  while (!current.winner && current.activeSide === botSide && guard < 200) {
    const action = chooseBotAction(current, botSide);
    if (!action) break;
    current = applyAction(current, action);
    guard += 1;
  }
  return current;
}

/** Runs a full bot-vs-bot duel; returns the final state (winner may be null if maxTurns hit). */
export function runBotDuel(initial: DuelState, maxTurns = 300): DuelState {
  let current = initial;
  let guard = 0;
  while (!current.winner && guard < maxTurns) {
    current = runBotTurn(current);
    guard += 1;
  }
  return current;
}
