/**
 * Tests for the field-duel skeleton engine (lib/game/field).
 * Explicit deck recipes are used heavily: createDuel does NOT shuffle
 * explicit decks, deck[0] is the top, and the first 5 cards are the
 * opening hand — so hand[0] below is exactly the card each test wants.
 */
import { describe, expect, it } from 'vitest';

import { runBotDuel, runBotTurn } from '../bot';
import {
  applyAction,
  createDuel,
  effectiveAtk,
  getLegalActions,
  otherSide,
} from '../engine';
import { FIELD_CARD_DEFS, PLACEHOLDER_DECK_DEF_IDS } from '../placeholder-cards';
import type { DuelState, DuelPhase } from '../types';

const FILLER = 'ph-atk-02'; // ذئب الليل 1400/900

function deckWith(handIds: string[], total = 20): string[] {
  const deck = [...handIds];
  while (deck.length < total) deck.push(FILLER);
  return deck;
}

function advanceToPhase(state: DuelState, phase: DuelPhase): DuelState {
  let s = state;
  for (let i = 0; i < 6 && !s.winner && s.phase !== phase; i++) {
    s = applyAction(s, { type: 'ADVANCE_PHASE' });
  }
  return s;
}

function passTurn(state: DuelState): DuelState {
  const side = state.activeSide;
  let s = state;
  for (let i = 0; i < 8 && !s.winner && s.activeSide === side; i++) {
    s = applyAction(s, { type: 'ADVANCE_PHASE' });
  }
  return s;
}

function legalTypes(state: DuelState): string[] {
  return getLegalActions(state, state.activeSide).map((a) => a.type);
}

describe('placeholder deck', () => {
  it('has 20 cards: 12 attack, 5 ability, 3 trap', () => {
    expect(PLACEHOLDER_DECK_DEF_IDS).toHaveLength(20);
    const kinds = PLACEHOLDER_DECK_DEF_IDS.map((id) => FIELD_CARD_DEFS[id].kind);
    expect(kinds.filter((k) => k === 'attack')).toHaveLength(12);
    expect(kinds.filter((k) => k === 'ability')).toHaveLength(5);
    expect(kinds.filter((k) => k === 'trap')).toHaveLength(3);
  });
});

describe('createDuel', () => {
  it('deals 5 cards each, 8000 LP, empty zones, player starts at draw phase', () => {
    const s = createDuel({ seed: 3 });
    expect(s.sides.player.hand).toHaveLength(5);
    expect(s.sides.opponent.hand).toHaveLength(5);
    expect(s.sides.player.deck).toHaveLength(15);
    expect(s.sides.player.lifePoints).toBe(8000);
    expect(s.sides.opponent.lifePoints).toBe(8000);
    expect(s.sides.player.attackZone.every((c) => c === null)).toBe(true);
    expect(s.sides.player.supportZone.every((c) => c === null)).toBe(true);
    expect(s.activeSide).toBe('player');
    expect(s.phase).toBe('draw');
    expect(s.turn).toBe(1);
    expect(s.winner).toBeNull();
  });

  it('gives no legal actions to the non-active side', () => {
    const s = createDuel({ seed: 3 });
    expect(getLegalActions(s, otherSide(s.activeSide))).toHaveLength(0);
  });
});

describe('summoning', () => {
  it('is illegal during the draw phase and legal in main phase', () => {
    const s0 = createDuel({ playerDeckDefIds: deckWith(['ph-atk-04']) });
    const illegal = applyAction(s0, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    expect(illegal).toBe(s0);

    const s1 = advanceToPhase(s0, 'main');
    const s2 = applyAction(s1, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    expect(s2.sides.player.attackZone[0]?.defId).toBe('ph-atk-04');
    expect(s2.sides.player.attackZone[0]?.position).toBe('attack');
    expect(s2.sides.player.hand).toHaveLength(4);
    expect(s2.normalSummonUsed).toBe(true);
  });

  it('allows only one normal summon per turn', () => {
    let s = createDuel({ playerDeckDefIds: deckWith(['ph-atk-04', 'ph-atk-06']) });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    const again = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    expect(again).toBe(s);
  });

  it('supports defense-position summon', () => {
    let s = createDuel({ playerDeckDefIds: deckWith(['ph-atk-05']) });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'defense' });
    expect(s.sides.player.attackZone[0]?.position).toBe('defense');
  });

  it('is blocked when the attack zone is full', () => {
    const s = createDuel({ playerDeckDefIds: deckWith(['ph-atk-04']) });
    const filled = advanceToPhase(s, 'main');
    // Fill the zone directly from the deck to simulate a full field.
    for (let i = 0; i < 5; i++) {
      filled.sides.player.attackZone[i] = filled.sides.player.deck[i];
    }
    const attempt = applyAction(filled, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    expect(attempt).toBe(filled);
  });
});

describe('traps and abilities (main phase)', () => {
  it('sets a trap face-down in the support zone', () => {
    let s = createDuel({ playerDeckDefIds: deckWith(['ph-trp-destroy']) });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SET_TRAP', handIndex: 0 });
    const trap = s.sides.player.supportZone[0];
    expect(trap?.defId).toBe('ph-trp-destroy');
    expect(trap?.faceDown).toBe(true);
    expect(s.sides.player.hand).toHaveLength(4);
  });

  it('boost ability adds +500 ATK and goes to the graveyard', () => {
    let s = createDuel({
      playerDeckDefIds: deckWith(['ph-atk-04', 'ph-abl-boost']),
    });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    // Pass a full round: opponent does nothing, back to player turn 3.
    s = passTurn(s);
    s = passTurn(s);
    s = advanceToPhase(s, 'main');
    const before = effectiveAtk(s.sides.player.attackZone[0]!);
    s = applyAction(s, { type: 'PLAY_ABILITY', handIndex: 0, targetZoneIndex: 0 });
    expect(effectiveAtk(s.sides.player.attackZone[0]!)).toBe(before + 500);
    expect(s.sides.player.graveyard.map((c) => c.defId)).toContain('ph-abl-boost');
  });

  it('draw ability draws a card and goes to the graveyard', () => {
    let s = createDuel({ playerDeckDefIds: deckWith(['ph-abl-draw']) });
    s = advanceToPhase(s, 'main');
    const deckBefore = s.sides.player.deck.length;
    s = applyAction(s, { type: 'PLAY_ABILITY', handIndex: 0 });
    expect(s.sides.player.deck).toHaveLength(deckBefore - 1);
    expect(s.sides.player.hand).toHaveLength(5); // -1 played, +1 drawn
    expect(s.sides.player.graveyard.map((c) => c.defId)).toContain('ph-abl-draw');
  });

  it('abilities and traps are illegal outside the main phase', () => {
    let s = createDuel({ playerDeckDefIds: deckWith(['ph-abl-draw', 'ph-trp-negate']) });
    s = advanceToPhase(s, 'battle');
    expect(legalTypes(s)).not.toContain('PLAY_ABILITY');
    expect(legalTypes(s)).not.toContain('SET_TRAP');
  });
});

describe('position change', () => {
  it('cannot change the turn it is summoned, can next turn, only once per turn', () => {
    let s = createDuel({ playerDeckDefIds: deckWith(['ph-atk-04']) });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    const sameTurn = applyAction(s, { type: 'CHANGE_POSITION', zoneIndex: 0 });
    expect(sameTurn).toBe(s);

    s = passTurn(s);
    s = passTurn(s);
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'CHANGE_POSITION', zoneIndex: 0 });
    expect(s.sides.player.attackZone[0]?.position).toBe('defense');
    const twice = applyAction(s, { type: 'CHANGE_POSITION', zoneIndex: 0 });
    expect(twice).toBe(s);
  });
});

describe('battle phase rules', () => {
  it('first player cannot attack on turn 1', () => {
    let s = createDuel({ playerDeckDefIds: deckWith(['ph-atk-04']) });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = advanceToPhase(s, 'battle');
    expect(legalTypes(s)).not.toContain('DECLARE_ATTACK');
  });

  it('direct attack is legal only against an empty attack zone and cuts LP', () => {
    let s = createDuel({
      playerDeckDefIds: deckWith([FILLER]),
      opponentDeckDefIds: deckWith(['ph-atk-04']),
    });
    s = passTurn(s); // player passes turn 1 without summoning
    s = advanceToPhase(s, 'main'); // opponent turn 2
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = advanceToPhase(s, 'battle');
    const direct = getLegalActions(s, 'opponent').find(
      (a) => a.type === 'DECLARE_ATTACK' && a.targetIndex === null,
    );
    expect(direct).toBeDefined();
    s = applyAction(s, direct!);
    expect(s.sides.player.lifePoints).toBe(8000 - 1900);
  });

  it('each card attacks at most once per turn', () => {
    let s = createDuel({
      playerDeckDefIds: deckWith([FILLER]),
      opponentDeckDefIds: deckWith(['ph-atk-04']),
    });
    s = passTurn(s);
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = advanceToPhase(s, 'battle');
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: null });
    const again = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: null });
    expect(again).toBe(s);
  });
});

describe('combat math', () => {
  /** Player summons hand[0] on turn 1, opponent summons hand[0] on turn 2, back to player battle on turn 3. */
  function duelToPlayerBattle(playerCard: string, opponentCard: string): DuelState {
    let s = createDuel({
      playerDeckDefIds: deckWith([playerCard]),
      opponentDeckDefIds: deckWith([opponentCard]),
    });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = passTurn(s);
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = passTurn(s);
    s = advanceToPhase(s, 'battle');
    return s;
  }

  it('stronger attacker destroys an attack-position target and deals the difference', () => {
    let s = duelToPlayerBattle('ph-atk-04', 'ph-atk-02'); // 1900 vs 1400
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: 0 });
    expect(s.sides.opponent.attackZone[0]).toBeNull();
    expect(s.sides.opponent.graveyard.map((c) => c.defId)).toContain('ph-atk-02');
    expect(s.sides.opponent.lifePoints).toBe(7500);
    expect(s.sides.player.attackZone[0]?.defId).toBe('ph-atk-04');
  });

  it('weaker attacker is destroyed and its controller takes the difference', () => {
    let s = duelToPlayerBattle('ph-atk-02', 'ph-atk-04'); // 1400 vs 1900
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: 0 });
    expect(s.sides.player.attackZone[0]).toBeNull();
    expect(s.sides.player.graveyard.map((c) => c.defId)).toContain('ph-atk-02');
    expect(s.sides.player.lifePoints).toBe(7500);
    expect(s.sides.opponent.lifePoints).toBe(8000);
  });

  it('equal ATK destroys both with no LP damage', () => {
    let s = duelToPlayerBattle('ph-atk-04', 'ph-atk-04'); // 1900 vs 1900
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: 0 });
    expect(s.sides.player.attackZone[0]).toBeNull();
    expect(s.sides.opponent.attackZone[0]).toBeNull();
    expect(s.sides.player.lifePoints).toBe(8000);
    expect(s.sides.opponent.lifePoints).toBe(8000);
  });

  it('ATK over DEF destroys the defender with no LP damage', () => {
    let s = createDuel({
      playerDeckDefIds: deckWith(['ph-atk-08']), // 2100 ATK
      opponentDeckDefIds: deckWith(['ph-atk-03']), // 2000 DEF
    });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = passTurn(s);
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'defense' });
    s = passTurn(s);
    s = advanceToPhase(s, 'battle');
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: 0 });
    expect(s.sides.opponent.attackZone[0]).toBeNull();
    expect(s.sides.opponent.lifePoints).toBe(8000);
    expect(s.sides.player.lifePoints).toBe(8000);
  });

  it('ATK under DEF destroys nothing and the attacker controller takes the difference', () => {
    let s = createDuel({
      playerDeckDefIds: deckWith(['ph-atk-06']), // 1700 ATK
      opponentDeckDefIds: deckWith(['ph-atk-05']), // 2200 DEF
    });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = passTurn(s);
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'defense' });
    s = passTurn(s);
    s = advanceToPhase(s, 'battle');
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: 0 });
    expect(s.sides.opponent.attackZone[0]?.defId).toBe('ph-atk-05');
    expect(s.sides.player.attackZone[0]?.defId).toBe('ph-atk-06');
    expect(s.sides.player.lifePoints).toBe(8000 - 500);
  });
});

describe('trap triggers on attack declaration', () => {
  /** Player has an attacker from turn 1; opponent only sets a trap on turn 2; player declares a direct attack on turn 3. */
  function duelWithTrap(trapId: string): DuelState {
    let s = createDuel({
      playerDeckDefIds: deckWith(['ph-atk-04']),
      opponentDeckDefIds: deckWith([trapId]),
    });
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SUMMON', handIndex: 0, position: 'attack' });
    s = passTurn(s);
    s = advanceToPhase(s, 'main');
    s = applyAction(s, { type: 'SET_TRAP', handIndex: 0 });
    s = passTurn(s);
    s = advanceToPhase(s, 'battle');
    return s;
  }

  it('destroy-attacker trap destroys the attacker before damage', () => {
    let s = duelWithTrap('ph-trp-destroy');
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: null });
    expect(s.sides.player.attackZone[0]).toBeNull();
    expect(s.sides.player.graveyard.map((c) => c.defId)).toContain('ph-atk-04');
    expect(s.sides.opponent.lifePoints).toBe(8000);
    expect(s.sides.opponent.graveyard.map((c) => c.defId)).toContain('ph-trp-destroy');
    expect(s.sides.opponent.supportZone.every((c) => c === null)).toBe(true);
  });

  it('negate-attack trap cancels the attack and consumes the attacker\'s attack', () => {
    let s = duelWithTrap('ph-trp-negate');
    s = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: null });
    expect(s.sides.player.attackZone[0]?.defId).toBe('ph-atk-04');
    expect(s.sides.player.attackZone[0]?.hasAttacked).toBe(true);
    expect(s.sides.opponent.lifePoints).toBe(8000);
    expect(s.sides.opponent.graveyard.map((c) => c.defId)).toContain('ph-trp-negate');
    const again = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: null });
    expect(again).toBe(s);
  });
});

describe('win conditions', () => {
  it('wins by reducing opponent LP to zero', () => {
    const s = createDuel({ playerDeckDefIds: deckWith(['ph-atk-08'], 20) });
    s.sides.opponent.lifePoints = 1500;
    const card = s.sides.player.hand.shift()!;
    s.sides.player.attackZone[0] = card;
    s.phase = 'battle';
    s.turn = 3;
    const after = applyAction(s, { type: 'DECLARE_ATTACK', attackerIndex: 0, targetIndex: null });
    expect(after.sides.opponent.lifePoints).toBeLessThanOrEqual(0);
    expect(after.winner).toBe('player');
    expect(after.endReason).toBe('lifePoints');
  });

  it('loses by deck-out when a draw is required from an empty deck', () => {
    let s = createDuel({
      playerDeckDefIds: deckWith(['ph-atk-04'], 5), // whole deck is the opening hand
      opponentDeckDefIds: deckWith(['ph-atk-04'], 20),
    });
    expect(s.sides.player.deck).toHaveLength(0);
    s = passTurn(s); // player turn 1 ends
    s = passTurn(s); // opponent turn 2 ends -> player must draw on turn 3
    expect(s.winner).toBe('opponent');
    expect(s.endReason).toBe('deckOut');
  });
});

describe('bot', () => {
  it('plays a legal full turn and passes to the other side', () => {
    const s0 = createDuel({ seed: 11 });
    const s1 = runBotTurn(s0);
    expect(s1.activeSide).toBe('opponent');
    expect(s1.turn).toBe(2);
  });

  it('completes a bot-vs-bot duel with a winner', () => {
    const final = runBotDuel(createDuel({ seed: 42 }), 300);
    expect(final.winner).not.toBeNull();
    expect(final.endReason).not.toBeNull();
    if (final.endReason === 'lifePoints') {
      const loser = otherSide(final.winner!);
      expect(final.sides[loser].lifePoints).toBeLessThanOrEqual(0);
    }
  });

  it('completes duels across several seeds', () => {
    for (const seed of [1, 7, 99, 1234]) {
      const final = runBotDuel(createDuel({ seed }), 300);
      expect(final.winner).not.toBeNull();
    }
  });
});
