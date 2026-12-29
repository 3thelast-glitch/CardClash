/**
 * lib/game/field/types.ts
 *
 * CardClash «ساحة المواجهة» (Field Duel) — new battlefield system skeleton.
 *
 * This is a SEPARATE battle system that will eventually replace the current
 * "card vs card" battle. It is built on the classic dueling-field structure:
 * two sides, field zones, turn phases, life points. All names, cards and
 * wording are CardClash-original placeholders — no third-party game content.
 *
 * Scope of this skeleton: structure + rules engine only, played with simple
 * placeholder cards. The real CardClash card conversion (types, balance,
 * design sheet) is a later step decided by Aziz and is NOT part of this file.
 */

export const FIELD_ZONE_SIZE = 5;
export const STARTING_LIFE_POINTS = 8000;
export const STARTING_HAND_SIZE = 5;

export type FieldSideId = 'player' | 'opponent';

/** attack = battler card, ability = activatable effect card, trap = set face-down trigger card. */
export type FieldCardKind = 'attack' | 'ability' | 'trap';

export type FieldPosition = 'attack' | 'defense';

export type DuelPhase = 'draw' | 'main' | 'battle' | 'end';

export type FieldEffectId =
  | 'boostAtk500'
  | 'drawCard'
  | 'destroyAttacker'
  | 'negateAttack';

export interface FieldCardDef {
  id: string;
  /** Arabic display name (placeholder wording for now). */
  name: string;
  kind: FieldCardKind;
  /** Only meaningful for kind === 'attack'. */
  atk: number;
  /** Only meaningful for kind === 'attack'. */
  def: number;
  effectId: FieldEffectId | null;
  description: string;
}

export interface FieldCardInstance {
  uid: number;
  defId: string;
  /** Current field position for attack cards; irrelevant in hand/deck. */
  position: FieldPosition;
  /** True for set traps (and any card placed face-down). */
  faceDown: boolean;
  hasAttacked: boolean;
  summonedThisTurn: boolean;
  positionChangedThisTurn: boolean;
  /** Accumulated ATK modifier while the card stays on the field. */
  atkBoost: number;
}

export interface FieldSideState {
  lifePoints: number;
  /** deck[0] is the top of the deck. */
  deck: FieldCardInstance[];
  hand: FieldCardInstance[];
  graveyard: FieldCardInstance[];
  attackZone: (FieldCardInstance | null)[];
  /** Shared zone for ability cards in play (none persist in this skeleton) and set traps. */
  supportZone: (FieldCardInstance | null)[];
}

export type DuelEndReason = 'lifePoints' | 'deckOut' | null;

export interface DuelState {
  sides: Record<FieldSideId, FieldSideState>;
  activeSide: FieldSideId;
  phase: DuelPhase;
  /** Turn counter: 1 = first player's first turn, increments at every turn pass. */
  turn: number;
  normalSummonUsed: boolean;
  winner: FieldSideId | null;
  endReason: DuelEndReason;
  /** Arabic event log lines, oldest first. */
  log: string[];
  nextUid: number;
}

export type FieldAction =
  | { type: 'ADVANCE_PHASE' }
  | { type: 'SUMMON'; handIndex: number; position: FieldPosition }
  | { type: 'SET_TRAP'; handIndex: number }
  | { type: 'PLAY_ABILITY'; handIndex: number; targetZoneIndex?: number }
  | { type: 'CHANGE_POSITION'; zoneIndex: number }
  | { type: 'DECLARE_ATTACK'; attackerIndex: number; targetIndex: number | null };
