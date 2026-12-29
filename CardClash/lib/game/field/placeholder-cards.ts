/**
 * lib/game/field/placeholder-cards.ts
 *
 * ⚠️ PLACEHOLDER CARDS — temporary stand-ins for the field-duel skeleton.
 *
 * These are NOT the real CardClash cards. They exist only so the new
 * battlefield structure (zones, phases, combat, traps, abilities) can be
 * played and tested end to end. The real card design sheet and conversion
 * of the existing CardClash cards is the LAST step of the plan, decided by
 * Aziz separately. Names are generic Arabic fantasy placeholders.
 */

import type { FieldCardDef } from './types';

const ATTACK_CARDS: FieldCardDef[] = [
  { id: 'ph-atk-01', name: 'محراب الصحراء', kind: 'attack', atk: 1600, def: 1000, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-02', name: 'ذئب الليل', kind: 'attack', atk: 1400, def: 900, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-03', name: 'عملاق الحجر', kind: 'attack', atk: 1200, def: 2000, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-04', name: 'فارس البرق', kind: 'attack', atk: 1900, def: 1000, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-05', name: 'حارس البوابة', kind: 'attack', atk: 1000, def: 2200, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-06', name: 'سيف الريح', kind: 'attack', atk: 1700, def: 1300, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-07', name: 'ثعبان الوادي', kind: 'attack', atk: 1300, def: 800, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-08', name: 'بطل الساحة', kind: 'attack', atk: 2100, def: 1600, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-09', name: 'رامي النجوم', kind: 'attack', atk: 1500, def: 1100, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-10', name: 'وحش الأعماق', kind: 'attack', atk: 2000, def: 1400, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-11', name: 'طائر الفجر', kind: 'attack', atk: 1100, def: 900, effectId: null, description: 'بطاقة هجوم تجريبية.' },
  { id: 'ph-atk-12', name: 'زعيم القبيلة', kind: 'attack', atk: 2400, def: 1800, effectId: null, description: 'بطاقة هجوم تجريبية.' },
];

const ABILITY_CARDS: FieldCardDef[] = [
  {
    id: 'ph-abl-boost',
    name: 'نفحة القوة',
    kind: 'ability',
    atk: 0,
    def: 0,
    effectId: 'boostAtk500',
    description: 'قدرة تجريبية: +500 هجوم لبطاقة هجوم عندك في الساحة حتى نهاية وجودها فيها.',
  },
  {
    id: 'ph-abl-draw',
    name: 'مخطوطة المعرفة',
    kind: 'ability',
    atk: 0,
    def: 0,
    effectId: 'drawCard',
    description: 'قدرة تجريبية: اسحب بطاقة واحدة.',
  },
];

const TRAP_CARDS: FieldCardDef[] = [
  {
    id: 'ph-trp-destroy',
    name: 'كمين الأشواك',
    kind: 'trap',
    atk: 0,
    def: 0,
    effectId: 'destroyAttacker',
    description: 'فخ تجريبي: عند إعلان الخصم هجومًا، دمّر البطاقة المهاجمة.',
  },
  {
    id: 'ph-trp-negate',
    name: 'درع الضباب',
    kind: 'trap',
    atk: 0,
    def: 0,
    effectId: 'negateAttack',
    description: 'فخ تجريبي: عند إعلان الخصم هجومًا، ألغِ ذلك الهجوم.',
  },
];

export const FIELD_CARD_DEFS: Record<string, FieldCardDef> = Object.fromEntries(
  [...ATTACK_CARDS, ...ABILITY_CARDS, ...TRAP_CARDS].map((def) => [def.id, def]),
);

/**
 * Placeholder deck recipe (20 cards):
 * 12 attack cards + 3x boost ability + 2x draw ability + 2x destroy trap + 1x negate trap.
 */
export const PLACEHOLDER_DECK_DEF_IDS: string[] = [
  ...ATTACK_CARDS.map((def) => def.id),
  'ph-abl-boost',
  'ph-abl-boost',
  'ph-abl-boost',
  'ph-abl-draw',
  'ph-abl-draw',
  'ph-trp-destroy',
  'ph-trp-destroy',
  'ph-trp-negate',
];

export function getFieldCardDef(defId: string): FieldCardDef {
  const def = FIELD_CARD_DEFS[defId];
  if (!def) {
    throw new Error(`Unknown field card def: ${defId}`);
  }
  return def;
}
