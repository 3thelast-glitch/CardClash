/**
 * app/screens/field-battle.tsx
 *
 * «ساحة المواجهة» — screen for the NEW field-duel skeleton (lib/game/field).
 * Functional first version: zones, phases, hand, life points and tap-to-act
 * interactions for every legal action the engine exposes. Played against
 * the simple built-in bot with placeholder cards. The legacy battle mode
 * is untouched and still available from the mode menu.
 */
import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Play, RotateCcw, Swords } from 'lucide-react-native';
import { ScreenContainer } from '@/components/screen-container';
import { LuxuryBackground } from '@/components/game/luxury-background';
import { ThemedText } from '@/components/ui/ThemedText';
import {
  COLOR,
  FONT,
  FONT_FAMILY,
  RADIUS,
  SEMANTIC_COLOR,
  SPACE,
} from '@/components/ui/design-tokens';
import {
  applyAction,
  effectiveAtk,
  getFieldCardDef,
  getLegalActions,
  runBotTurn,
  createDuel,
  type DuelPhase,
  type DuelState,
  type FieldCardInstance,
} from '@/lib/game/field';

const PHASE_LABEL: Record<DuelPhase, string> = {
  draw: 'السحب',
  main: 'الرئيسية',
  battle: 'المعركة',
  end: 'الإنهاء',
};

const KIND_COLOR: Record<string, string> = {
  attack: SEMANTIC_COLOR.accent.secondary,
  ability: COLOR.lightning,
  trap: SEMANTIC_COLOR.status.danger,
};

const KIND_LABEL: Record<string, string> = {
  attack: 'هجوم',
  ability: 'قدرة',
  trap: 'فخ',
};

function ZoneTile({
  card,
  hideFaceDown,
  selected,
  targetable,
  onPress,
}: {
  card: FieldCardInstance | null;
  hideFaceDown: boolean;
  selected?: boolean;
  targetable?: boolean;
  onPress?: () => void;
}) {
  if (!card) {
    return (
      <View style={[styles.tile, styles.tileEmpty]}>
        <ThemedText type="caption" style={styles.tileEmptyText}>
          فارغة
        </ThemedText>
      </View>
    );
  }
  const def = getFieldCardDef(card.defId);
  if (card.faceDown && hideFaceDown) {
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onPress}
        style={[styles.tile, styles.tileFaceDown]}
      >
        <ThemedText type="caption" style={styles.tileFaceDownText}>
          بطاقة
          {'\n'}
          مقلوبة
        </ThemedText>
      </TouchableOpacity>
    );
  }
  const kindColor = KIND_COLOR[def.kind];
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={[
        styles.tile,
        { borderColor: kindColor },
        card.position === 'defense' && def.kind === 'attack' && styles.tileDefense,
        selected && styles.tileSelected,
        targetable && styles.tileTargetable,
      ]}
    >
      <ThemedText type="caption" style={[styles.tileKind, { color: kindColor }]}>
        {card.faceDown ? 'فخ منصوب' : KIND_LABEL[def.kind]}
      </ThemedText>
      <ThemedText type="caption" style={styles.tileName} numberOfLines={2}>
        {def.name}
      </ThemedText>
      {def.kind === 'attack' && (
        <ThemedText type="caption" style={styles.tileStats} forceLtr>
          {effectiveAtk(card)}/{def.def}
        </ThemedText>
      )}
      {def.kind === 'attack' && (
        <ThemedText type="caption" style={styles.tilePosition}>
          {card.position === 'attack' ? 'وضع الهجوم' : 'وضع الدفاع'}
          {card.hasAttacked ? ' • هاجم' : ''}
        </ThemedText>
      )}
    </TouchableOpacity>
  );
}

export default function FieldBattleScreen() {
  const router = useRouter();
  const [duel, setDuel] = useState<DuelState>(() => createDuel({ seed: 20261229 }));
  const [selectedHand, setSelectedHand] = useState<number | null>(null);
  const [selectedZone, setSelectedZone] = useState<number | null>(null);
  const [selectedAttacker, setSelectedAttacker] = useState<number | null>(null);
  const [pendingBoostHand, setPendingBoostHand] = useState<number | null>(null);

  const isPlayerTurn = duel.activeSide === 'player' && !duel.winner;
  const legal = getLegalActions(duel, 'player');
  const player = duel.sides.player;
  const opponent = duel.sides.opponent;

  const clearSelection = () => {
    setSelectedHand(null);
    setSelectedZone(null);
    setSelectedAttacker(null);
    setPendingBoostHand(null);
  };

  const act = (action: Parameters<typeof applyAction>[1]) => {
    setDuel((current) => applyAction(current, action));
    clearSelection();
  };

  const handleHandPress = (handIndex: number) => {
    if (!isPlayerTurn) return;
    const card = player.hand[handIndex];
    if (!card) return;
    const def = getFieldCardDef(card.defId);
    if (def.kind === 'ability' && def.effectId === 'boostAtk500' && duel.phase === 'main') {
      setPendingBoostHand(handIndex);
      setSelectedHand(null);
      setSelectedZone(null);
      return;
    }
    setPendingBoostHand(null);
    setSelectedAttacker(null);
    setSelectedZone(null);
    setSelectedHand((prev) => (prev === handIndex ? null : handIndex));
  };

  const handleOwnZonePress = (zoneIndex: number) => {
    if (!isPlayerTurn) return;
    if (pendingBoostHand !== null) {
      act({ type: 'PLAY_ABILITY', handIndex: pendingBoostHand, targetZoneIndex: zoneIndex });
      return;
    }
    if (duel.phase === 'battle') {
      setSelectedAttacker((prev) => (prev === zoneIndex ? null : zoneIndex));
      setSelectedZone(null);
      return;
    }
    setSelectedZone((prev) => (prev === zoneIndex ? null : zoneIndex));
    setSelectedHand(null);
  };

  const handleOpponentZonePress = (zoneIndex: number) => {
    if (!isPlayerTurn || duel.phase !== 'battle' || selectedAttacker === null) return;
    act({ type: 'DECLARE_ATTACK', attackerIndex: selectedAttacker, targetIndex: zoneIndex });
  };

  const selectedHandCard =
    selectedHand !== null ? player.hand[selectedHand] : undefined;
  const selectedHandDef = selectedHandCard
    ? getFieldCardDef(selectedHandCard.defId)
    : undefined;
  const canDirectAttack =
    selectedAttacker !== null &&
    legal.some(
      (a) => a.type === 'DECLARE_ATTACK' && a.attackerIndex === selectedAttacker && a.targetIndex === null,
    );
  const canChangePosition =
    selectedZone !== null &&
    legal.some((a) => a.type === 'CHANGE_POSITION' && a.zoneIndex === selectedZone);

  const newDuel = () => {
    setDuel(createDuel({ seed: Math.floor(Math.random() * 1_000_000) + 1 }));
    clearSelection();
  };

  return (
    <ScreenContainer edges={['top', 'bottom', 'left', 'right']}>
      <LuxuryBackground>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          {/* Header */}
          <View style={styles.topBar}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="رجوع"
              onPress={() => router.back()}
              style={styles.backButton}
            >
              <ArrowLeft size={20} color={SEMANTIC_COLOR.accent.primary} />
            </TouchableOpacity>
            <View style={styles.headerCopy}>
              <ThemedText type="title">ساحة المواجهة</ThemedText>
              <ThemedText type="subtitle">
                نظام ساحة جديد — نسخة هيكلية تجريبية ببطاقات مؤقتة.
              </ThemedText>
            </View>
            <Swords size={26} color={SEMANTIC_COLOR.accent.primary} />
          </View>

          {/* Status strip */}
          <View style={styles.statusBar}>
            <View style={styles.statusCell}>
              <ThemedText type="caption" style={styles.statusLabel}>
                نقاط حياة الخصم
              </ThemedText>
              <ThemedText type="defaultSemiBold" style={styles.lpOpponent} forceLtr>
                {opponent.lifePoints}
              </ThemedText>
            </View>
            <View style={styles.statusCell}>
              <ThemedText type="caption" style={styles.statusLabel}>
                الدور {duel.turn} — {duel.activeSide === 'player' ? 'دورك' : 'دور الخصم'}
              </ThemedText>
              <ThemedText type="defaultSemiBold">
                مرحلة {PHASE_LABEL[duel.phase]}
              </ThemedText>
            </View>
            <View style={styles.statusCell}>
              <ThemedText type="caption" style={styles.statusLabel}>
                نقاط حياتك
              </ThemedText>
              <ThemedText type="defaultSemiBold" style={styles.lpPlayer} forceLtr>
                {player.lifePoints}
              </ThemedText>
            </View>
          </View>

          {duel.winner && (
            <View style={styles.winnerBanner}>
              <ThemedText type="defaultSemiBold" style={styles.winnerText}>
                {duel.winner === 'player' ? 'فزت بالمواجهة!' : 'فاز الخصم بالمواجهة.'}
              </ThemedText>
              <ThemedText type="caption">
                {duel.endReason === 'deckOut' ? 'حُسمت بنفاد مجموعة أحد الطرفين.' : 'حُسمت بنقاط الحياة.'}
              </ThemedText>
            </View>
          )}

          {/* Opponent field */}
          <ThemedText type="label" style={styles.zoneTitle}>
            ساحة الخصم — مجموعة {opponent.deck.length} • مقبرة {opponent.graveyard.length} • يد {opponent.hand.length}
          </ThemedText>
          <View style={styles.zoneRow}>
            {opponent.supportZone.map((card, i) => (
              <ZoneTile key={`os-${i}`} card={card} hideFaceDown />
            ))}
          </View>
          <View style={styles.zoneRow}>
            {opponent.attackZone.map((card, i) => (
              <ZoneTile
                key={`oa-${i}`}
                card={card}
                hideFaceDown
                targetable={selectedAttacker !== null && card !== null}
                onPress={() => handleOpponentZonePress(i)}
              />
            ))}
          </View>

          <View style={styles.divider} />

          {/* Player field */}
          <View style={styles.zoneRow}>
            {player.attackZone.map((card, i) => (
              <ZoneTile
                key={`pa-${i}`}
                card={card}
                hideFaceDown={false}
                selected={selectedAttacker === i || selectedZone === i}
                onPress={() => handleOwnZonePress(i)}
              />
            ))}
          </View>
          <View style={styles.zoneRow}>
            {player.supportZone.map((card, i) => (
              <ZoneTile key={`ps-${i}`} card={card} hideFaceDown={false} />
            ))}
          </View>
          <ThemedText type="label" style={styles.zoneTitle}>
            ساحتك — مجموعة {player.deck.length} • مقبرة {player.graveyard.length}
          </ThemedText>

          {/* Action panel */}
          <View style={styles.panel}>
            {pendingBoostHand !== null && (
              <ThemedText type="defaultSemiBold" style={styles.panelHint}>
                اختر بطاقة هجوم في ساحتك لتفعيل «نفحة القوة» عليها.
              </ThemedText>
            )}
            {selectedHandDef && duel.phase === 'main' && selectedHand !== null && (
              <View style={styles.panelRow}>
                {selectedHandDef.kind === 'attack' && (
                  <>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => act({ type: 'SUMMON', handIndex: selectedHand, position: 'attack' })}
                    >
                      <ThemedText type="defaultSemiBold">استدعاء — هجوم</ThemedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => act({ type: 'SUMMON', handIndex: selectedHand, position: 'defense' })}
                    >
                      <ThemedText type="defaultSemiBold">استدعاء — دفاع</ThemedText>
                    </TouchableOpacity>
                  </>
                )}
                {selectedHandDef.kind === 'trap' && (
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => act({ type: 'SET_TRAP', handIndex: selectedHand })}
                  >
                    <ThemedText type="defaultSemiBold">نصب الفخ مقلوبًا</ThemedText>
                  </TouchableOpacity>
                )}
                {selectedHandDef.kind === 'ability' && selectedHandDef.effectId === 'drawCard' && (
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => act({ type: 'PLAY_ABILITY', handIndex: selectedHand })}
                  >
                    <ThemedText type="defaultSemiBold">تفعيل القدرة</ThemedText>
                  </TouchableOpacity>
                )}
              </View>
            )}
            {canChangePosition && selectedZone !== null && (
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => act({ type: 'CHANGE_POSITION', zoneIndex: selectedZone })}
              >
                <ThemedText type="defaultSemiBold">تبديل الوضعية</ThemedText>
              </TouchableOpacity>
            )}
            {duel.phase === 'battle' && selectedAttacker !== null && (
              <View style={styles.panelRow}>
                <ThemedText type="defaultSemiBold" style={styles.panelHint}>
                  اختر هدفًا في ساحة الخصم.
                </ThemedText>
                {canDirectAttack && (
                  <TouchableOpacity
                    style={[styles.actionButton, styles.directButton]}
                    onPress={() =>
                      act({ type: 'DECLARE_ATTACK', attackerIndex: selectedAttacker, targetIndex: null })
                    }
                  >
                    <ThemedText type="defaultSemiBold">هجوم مباشر</ThemedText>
                  </TouchableOpacity>
                )}
              </View>
            )}
            {!duel.winner && duel.activeSide === 'player' && (
              <TouchableOpacity
                style={[styles.actionButton, styles.phaseButton]}
                onPress={() => act({ type: 'ADVANCE_PHASE' })}
              >
                <Play size={16} color={SEMANTIC_COLOR.text.inverse} />
                <ThemedText type="defaultSemiBold" style={styles.phaseButtonText}>
                  {duel.phase === 'end' ? 'إنهاء الدور' : 'المرحلة التالية'}
                </ThemedText>
              </TouchableOpacity>
            )}
            {!duel.winner && duel.activeSide === 'opponent' && (
              <TouchableOpacity
                style={[styles.actionButton, styles.phaseButton]}
                onPress={() => {
                  setDuel((current) => runBotTurn(current));
                  clearSelection();
                }}
              >
                <Play size={16} color={SEMANTIC_COLOR.text.inverse} />
                <ThemedText type="defaultSemiBold" style={styles.phaseButtonText}>
                  تشغيل دور الخصم
                </ThemedText>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.actionButton} onPress={newDuel}>
              <RotateCcw size={16} color={SEMANTIC_COLOR.text.primary} />
              <ThemedText type="defaultSemiBold">مواجهة جديدة</ThemedText>
            </TouchableOpacity>
          </View>

          {/* Hand */}
          <ThemedText type="label" style={styles.zoneTitle}>
            يدك — اضغط بطاقة لاختيارها
          </ThemedText>
          <View style={styles.handRow}>
            {player.hand.map((card, i) => {
              const def = getFieldCardDef(card.defId);
              const kindColor = KIND_COLOR[def.kind];
              return (
                <TouchableOpacity
                  key={card.uid}
                  activeOpacity={0.85}
                  onPress={() => handleHandPress(i)}
                  style={[
                    styles.handCard,
                    { borderColor: kindColor },
                    selectedHand === i && styles.tileSelected,
                    pendingBoostHand === i && styles.tileSelected,
                  ]}
                >
                  <ThemedText type="caption" style={[styles.tileKind, { color: kindColor }]}>
                    {KIND_LABEL[def.kind]}
                  </ThemedText>
                  <ThemedText type="caption" style={styles.tileName} numberOfLines={2}>
                    {def.name}
                  </ThemedText>
                  {def.kind === 'attack' ? (
                    <ThemedText type="caption" style={styles.tileStats} forceLtr>
                      {def.atk}/{def.def}
                    </ThemedText>
                  ) : (
                    <ThemedText type="caption" style={styles.tilePosition} numberOfLines={2}>
                      {def.description}
                    </ThemedText>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Log */}
          <View style={styles.logBox}>
            <ThemedText type="label" style={styles.zoneTitle}>
              سجل المواجهة
            </ThemedText>
            {duel.log.slice(-4).map((line, i) => (
              <ThemedText key={`${i}-${line}`} type="caption" style={styles.logLine}>
                {line}
              </ThemedText>
            ))}
          </View>
        </ScrollView>
      </LuxuryBackground>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scroll: {
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
    padding: SPACE.lg,
    paddingBottom: SPACE.xxxl,
    gap: SPACE.md,
  },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: 'rgba(19,30,47,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, alignItems: 'flex-end' },
  statusBar: {
    flexDirection: 'row',
    gap: SPACE.sm,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  statusCell: { flex: 1, alignItems: 'center', gap: 2 },
  statusLabel: { color: SEMANTIC_COLOR.text.secondary, textAlign: 'center' },
  lpOpponent: { color: SEMANTIC_COLOR.status.danger, fontFamily: FONT_FAMILY.latinBold, fontSize: FONT.lg },
  lpPlayer: { color: SEMANTIC_COLOR.status.success, fontFamily: FONT_FAMILY.latinBold, fontSize: FONT.lg },
  winnerBanner: {
    backgroundColor: COLOR.goldFill,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.accent.primary,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    alignItems: 'center',
    gap: 2,
  },
  winnerText: { color: SEMANTIC_COLOR.accent.primary },
  zoneTitle: { color: SEMANTIC_COLOR.text.secondary },
  zoneRow: { flexDirection: 'row', gap: SPACE.xs },
  divider: {
    height: 1,
    backgroundColor: SEMANTIC_COLOR.border.subtle,
    marginVertical: SPACE.xs,
  },
  tile: {
    flex: 1,
    minHeight: 92,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderRadius: RADIUS.sm,
    padding: SPACE.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tileEmpty: {
    borderStyle: 'dashed',
    backgroundColor: 'transparent',
  },
  tileEmptyText: { color: SEMANTIC_COLOR.text.secondary, fontSize: FONT.xs },
  tileFaceDown: {
    backgroundColor: SEMANTIC_COLOR.surface.raised,
    borderColor: SEMANTIC_COLOR.accent.secondary,
  },
  tileFaceDownText: { color: SEMANTIC_COLOR.text.secondary, textAlign: 'center', fontSize: FONT.xs },
  tileDefense: { opacity: 0.78, transform: [{ rotate: '0deg' }] },
  tileSelected: {
    borderColor: SEMANTIC_COLOR.border.active,
    borderWidth: 2,
    backgroundColor: COLOR.goldFill,
  },
  tileTargetable: { borderColor: SEMANTIC_COLOR.status.danger },
  tileKind: { fontSize: FONT.xs, fontFamily: FONT_FAMILY.medium },
  tileName: { textAlign: 'center', fontFamily: FONT_FAMILY.medium, fontSize: FONT.xs + 1 },
  tileStats: { fontFamily: FONT_FAMILY.latinBold, fontSize: FONT.sm, color: SEMANTIC_COLOR.text.primary },
  tilePosition: { fontSize: FONT.xs, color: SEMANTIC_COLOR.text.secondary, textAlign: 'center' },
  panel: {
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  panelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, alignItems: 'center' },
  panelHint: { color: SEMANTIC_COLOR.accent.primary },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: SEMANTIC_COLOR.surface.raised,
    borderRadius: RADIUS.pill,
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
  directButton: { borderColor: SEMANTIC_COLOR.status.danger },
  phaseButton: {
    backgroundColor: SEMANTIC_COLOR.accent.primary,
    borderColor: SEMANTIC_COLOR.accent.primary,
    justifyContent: 'center',
  },
  phaseButtonText: { color: SEMANTIC_COLOR.text.inverse },
  handRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs },
  handCard: {
    width: '31%',
    minHeight: 96,
    borderWidth: 1,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderRadius: RADIUS.sm,
    padding: SPACE.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  logBox: {
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.xxs,
  },
  logLine: { color: SEMANTIC_COLOR.text.secondary },
});
