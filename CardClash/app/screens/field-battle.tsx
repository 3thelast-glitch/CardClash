/**
 * app/screens/field-battle.tsx
 *
 * «ساحة المواجهة» — screen for the NEW field-duel skeleton (lib/game/field).
 * Functional first version: zones, phases, hand, life points and tap-to-act
 * interactions for every legal action the engine exposes. Played against
 * the simple built-in bot with placeholder cards. The legacy battle mode
 * is untouched and still available from the mode menu.
 */
import React, { useCallback, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Expand, Play, RotateCcw, Swords } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { ScreenContainer } from '@/components/screen-container';
import { LuxuryBackground } from '@/components/game/luxury-background';
import { ThemedText } from '@/components/ui/ThemedText';
import {
  COLOR,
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
        <ThemedText type="caption" style={styles.tileFaceDownText} numberOfLines={1}>
          بطاقة مقلوبة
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
  const [zoomPercent, setZoomPercent] = useState(100);
  const [fieldViewportSize, setFieldViewportSize] = useState({ width: 390, height: 420 });

  const zoomScale = useSharedValue(1);
  const savedZoomScale = useSharedValue(1);
  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const savedPanX = useSharedValue(0);
  const savedPanY = useSharedValue(0);
  const fieldViewportWidth = useSharedValue(390);
  const fieldViewportHeight = useSharedValue(420);

  const clampPan = useCallback((x: number, y: number, nextScale: number, width: number, height: number) => {
    const maxX = Math.max(0, (width * (nextScale - 1)) / 2);
    const maxY = Math.max(0, (height * (nextScale - 1)) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }, []);

  const applyZoom = useCallback(
    (nextScale: number, nextX = 0, nextY = 0, animated = true) => {
      const clampedScale = Math.min(2.5, Math.max(0.6, nextScale));
      const clampedPan = clampPan(
        nextX,
        nextY,
        clampedScale,
        fieldViewportSize.width,
        fieldViewportSize.height,
      );
      zoomScale.value = animated
        ? withTiming(clampedScale, { duration: 220 })
        : clampedScale;
      panX.value = animated ? withTiming(clampedPan.x, { duration: 220 }) : clampedPan.x;
      panY.value = animated ? withTiming(clampedPan.y, { duration: 220 }) : clampedPan.y;
      setZoomPercent(Math.round(clampedScale * 100));
    },
    [clampPan, fieldViewportSize.height, fieldViewportSize.width, panX, panY, zoomScale],
  );

  const toggleZoom = useCallback(
    (locationX?: number, locationY?: number) => {
      if (zoomScale.value > 1.05) {
        applyZoom(1, 0, 0);
        return;
      }
      const targetScale = 2;
      let targetX = 0;
      let targetY = 0;
      if (
        typeof locationX === 'number' &&
        typeof locationY === 'number' &&
        fieldViewportSize.width > 0 &&
        fieldViewportSize.height > 0
      ) {
        const offsetX = locationX - fieldViewportSize.width / 2;
        const offsetY = locationY - fieldViewportSize.height / 2;
        targetX = -offsetX * targetScale;
        targetY = -offsetY * targetScale;
      }
      applyZoom(targetScale, targetX, targetY);
    },
    [applyZoom, fieldViewportSize.height, fieldViewportSize.width, zoomScale],
  );

  const handleFieldLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      if (width <= 0 || height <= 0) return;
      fieldViewportWidth.value = width;
      fieldViewportHeight.value = height;
      // Re-clamp an existing pan offset against the new bounds so a
      // resize/rotation cannot leave the zoomed field drifted past an edge.
      const reclamped = clampPan(panX.value, panY.value, zoomScale.value, width, height);
      panX.value = reclamped.x;
      panY.value = reclamped.y;
      setFieldViewportSize((current) =>
        Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1
          ? current
          : { width, height },
      );
    },
    [clampPan, fieldViewportHeight, fieldViewportWidth, panX, panY, zoomScale],
  );

  const pinchGesture = Gesture.Pinch()
    .onStart(() => {
      savedZoomScale.value = zoomScale.value;
      savedPanX.value = panX.value;
      savedPanY.value = panY.value;
    })
    .onUpdate((event) => {
      const nextScale = Math.min(2.5, Math.max(0.6, savedZoomScale.value * event.scale));
      const ratio = nextScale / savedZoomScale.value;
      const focalOffsetX = event.focalX - fieldViewportWidth.value / 2;
      const focalOffsetY = event.focalY - fieldViewportHeight.value / 2;
      const desiredX = focalOffsetX - (focalOffsetX - savedPanX.value) * ratio;
      const desiredY = focalOffsetY - (focalOffsetY - savedPanY.value) * ratio;
      const maxX = Math.max(0, (fieldViewportWidth.value * (nextScale - 1)) / 2);
      const maxY = Math.max(0, (fieldViewportHeight.value * (nextScale - 1)) / 2);
      zoomScale.value = nextScale;
      panX.value = Math.min(maxX, Math.max(-maxX, desiredX));
      panY.value = Math.min(maxY, Math.max(-maxY, desiredY));
    })
    .onEnd(() => {
      runOnJS(setZoomPercent)(Math.round(zoomScale.value * 100));
    });

  const panGesture = Gesture.Pan()
    // Disabled at fit view so a slightly jittery tap can never be stolen
    // from a zone tile; enabled only while zoomed (zoomPercent is state).
    .enabled(zoomPercent > 101)
    .minDistance(10)
    .minPointers(1)
    .maxPointers(1)
    .onStart(() => {
      savedPanX.value = panX.value;
      savedPanY.value = panY.value;
    })
    .onUpdate((event) => {
      if (zoomScale.value <= 1.01) {
        panX.value = 0;
        panY.value = 0;
        return;
      }
      const maxX = Math.max(0, (fieldViewportWidth.value * (zoomScale.value - 1)) / 2);
      const maxY = Math.max(0, (fieldViewportHeight.value * (zoomScale.value - 1)) / 2);
      panX.value = Math.min(maxX, Math.max(-maxX, savedPanX.value + event.translationX));
      panY.value = Math.min(maxY, Math.max(-maxY, savedPanY.value + event.translationY));
    });

  const doubleTapGesture = Gesture.Tap()
    .numberOfTaps(2)
    .maxDuration(300)
    .onStart((event) => {
      runOnJS(toggleZoom)(event.x, event.y);
    });

  const fieldGestures = Gesture.Simultaneous(pinchGesture, panGesture, doubleTapGesture);

  const fieldAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: panX.value },
      { translateY: panY.value },
      { scale: zoomScale.value },
    ],
  }));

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
    applyZoom(1, 0, 0, false);
  };

  return (
    <ScreenContainer edges={['top', 'bottom', 'left', 'right']}>
      <LuxuryBackground>
        <View style={styles.screen}>
          {/* Header */}
          <View style={styles.topBar}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="رجوع"
              hitSlop={{ top: 5, bottom: 5, left: 5, right: 5 }}
              onPress={() => router.back()}
              style={styles.backButton}
            >
              <ArrowLeft size={18} color={SEMANTIC_COLOR.accent.primary} />
            </TouchableOpacity>
            <View style={styles.headerCopy}>
              <ThemedText style={styles.title}>ساحة المواجهة</ThemedText>
              <ThemedText style={styles.subtitle} numberOfLines={1}>
                نسخة هيكلية ببطاقات مؤقتة
              </ThemedText>
            </View>
            <Swords size={22} color={SEMANTIC_COLOR.accent.primary} />
          </View>

          {/* Status strip */}
          <View style={styles.statusBar}>
            <View style={styles.statusCell}>
              <ThemedText style={styles.statusLabel} numberOfLines={1}>
                نقاط حياة الخصم
              </ThemedText>
              <ThemedText style={styles.lpOpponent} forceLtr>
                {opponent.lifePoints}
              </ThemedText>
            </View>
            <View style={styles.statusCell}>
              <ThemedText style={styles.statusLabel} numberOfLines={1}>
                الدور {duel.turn} — {duel.activeSide === 'player' ? 'دورك' : 'دور الخصم'}
              </ThemedText>
              <ThemedText style={styles.phaseText} numberOfLines={1}>
                مرحلة {PHASE_LABEL[duel.phase]}
              </ThemedText>
            </View>
            <View style={styles.statusCell}>
              <ThemedText style={styles.statusLabel} numberOfLines={1}>
                نقاط حياتك
              </ThemedText>
              <ThemedText style={styles.lpPlayer} forceLtr>
                {player.lifePoints}
              </ThemedText>
            </View>
          </View>

          {duel.winner && (
            <View style={styles.winnerBanner}>
              <ThemedText style={styles.winnerText} numberOfLines={1}>
                {duel.winner === 'player' ? 'فزت بالمواجهة!' : 'فاز الخصم بالمواجهة.'}{' '}
                {duel.endReason === 'deckOut' ? 'حُسمت بنفاد المجموعة.' : 'حُسمت بنقاط الحياة.'}
              </ThemedText>
            </View>
          )}

          {/* Zoomable field: the whole duel board stays inside this viewport. */}
          <View style={styles.fieldViewport}>
            <View style={styles.zoomToolbar}>
              <ThemedText style={styles.zoomHint} numberOfLines={1}>
                قرّب بإصبعين أو انقر مرتين
              </ThemedText>
              <View style={styles.zoomControls}>
                <ThemedText style={styles.zoomPercent} forceLtr>
                  {zoomPercent}%
                </ThemedText>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="إعادة ضبط عرض الملعب"
                  hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                  onPress={() => applyZoom(1, 0, 0)}
                  style={styles.zoomResetButton}
                >
                  <Expand size={14} color={SEMANTIC_COLOR.accent.primary} />
                </TouchableOpacity>
              </View>
            </View>
            <View
              testID="field-zoom-viewport"
              style={styles.fieldClip}
              onLayout={handleFieldLayout}
            >
              <GestureDetector gesture={fieldGestures}>
                <View style={styles.fieldGestureRoot}>
                <Animated.View testID="field-canvas" style={[styles.fieldCanvas, fieldAnimatedStyle]}>
                  {/* Opponent field */}
                  <ThemedText style={styles.zoneTitle} numberOfLines={1}>
                    ساحة الخصم — مجموعة {opponent.deck.length} • مقبرة {opponent.graveyard.length} • يد {opponent.hand.length}
                  </ThemedText>
                  <View style={[styles.zoneRow, styles.supportRow]}>
                    {opponent.supportZone.map((card, i) => (
                      <ZoneTile key={`os-${i}`} card={card} hideFaceDown />
                    ))}
                  </View>
                  <View style={[styles.zoneRow, styles.attackRow]}>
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

                  <View style={styles.divider}>
                    <ThemedText style={styles.dividerText} numberOfLines={1}>
                      خط المواجهة — مرحلة {PHASE_LABEL[duel.phase]}
                    </ThemedText>
                  </View>

                  {/* Player field */}
                  <View style={[styles.zoneRow, styles.attackRow]}>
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
                  <View style={[styles.zoneRow, styles.supportRow]}>
                    {player.supportZone.map((card, i) => (
                      <ZoneTile key={`ps-${i}`} card={card} hideFaceDown={false} />
                    ))}
                  </View>
                  <ThemedText style={styles.zoneTitle} numberOfLines={1}>
                    ساحتك — مجموعة {player.deck.length} • مقبرة {player.graveyard.length}
                  </ThemedText>
                </Animated.View>
                </View>
              </GestureDetector>
            </View>
          </View>

          {/* Action panel */}
          <View style={styles.panel}>
            {pendingBoostHand !== null && (
              <ThemedText style={styles.panelHint} numberOfLines={1}>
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
                      <ThemedText style={styles.actionButtonText}>استدعاء — هجوم</ThemedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => act({ type: 'SUMMON', handIndex: selectedHand, position: 'defense' })}
                    >
                      <ThemedText style={styles.actionButtonText}>استدعاء — دفاع</ThemedText>
                    </TouchableOpacity>
                  </>
                )}
                {selectedHandDef.kind === 'trap' && (
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => act({ type: 'SET_TRAP', handIndex: selectedHand })}
                  >
                    <ThemedText style={styles.actionButtonText}>نصب الفخ مقلوبًا</ThemedText>
                  </TouchableOpacity>
                )}
                {selectedHandDef.kind === 'ability' && selectedHandDef.effectId === 'drawCard' && (
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => act({ type: 'PLAY_ABILITY', handIndex: selectedHand })}
                  >
                    <ThemedText style={styles.actionButtonText}>تفعيل القدرة</ThemedText>
                  </TouchableOpacity>
                )}
              </View>
            )}
            {canChangePosition && selectedZone !== null && (
              <TouchableOpacity
                style={styles.actionButton}
                onPress={() => act({ type: 'CHANGE_POSITION', zoneIndex: selectedZone })}
              >
                <ThemedText style={styles.actionButtonText}>تبديل الوضعية</ThemedText>
              </TouchableOpacity>
            )}
            {duel.phase === 'battle' && selectedAttacker !== null && (
              <View style={styles.panelRow}>
                <ThemedText style={styles.panelHint} numberOfLines={1}>
                  اختر هدفًا في ساحة الخصم.
                </ThemedText>
                {canDirectAttack && (
                  <TouchableOpacity
                    style={[styles.actionButton, styles.directButton]}
                    onPress={() =>
                      act({ type: 'DECLARE_ATTACK', attackerIndex: selectedAttacker, targetIndex: null })
                    }
                  >
                    <ThemedText style={styles.actionButtonText}>هجوم مباشر</ThemedText>
                  </TouchableOpacity>
                )}
              </View>
            )}
            <View style={styles.panelRow}>
              {!duel.winner && duel.activeSide === 'player' && (
                <TouchableOpacity
                  style={[styles.actionButton, styles.phaseButton]}
                  onPress={() => act({ type: 'ADVANCE_PHASE' })}
                >
                  <Play size={15} color={SEMANTIC_COLOR.text.inverse} />
                  <ThemedText style={styles.phaseButtonText}>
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
                  <Play size={15} color={SEMANTIC_COLOR.text.inverse} />
                  <ThemedText style={styles.phaseButtonText}>تشغيل دور الخصم</ThemedText>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="مواجهة جديدة"
                style={[styles.actionButton, styles.newDuelButton]}
                onPress={newDuel}
              >
                <RotateCcw size={16} color={SEMANTIC_COLOR.text.primary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Compact event log */}
          <View style={styles.logBox}>
            <ThemedText style={styles.logTitle} numberOfLines={1}>
              السجل
            </ThemedText>
            <View style={styles.logLines}>
              {duel.log.slice(-2).map((line, i) => (
                <ThemedText key={`${i}-${line}`} style={styles.logLine} numberOfLines={1}>
                  {line}
                </ThemedText>
              ))}
            </View>
          </View>

          {/* Hand: a single Duel-Links-style row anchored to the bottom. */}
          <View style={styles.handSection}>
            <View style={styles.handHeader}>
              <ThemedText style={styles.handTitle} numberOfLines={1}>
                يدك
              </ThemedText>
              <ThemedText style={styles.handHint} numberOfLines={1}>
                اضغط بطاقة لاختيارها — مرّر أفقيًا عند ازدحام اليد
              </ThemedText>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.handRow}
            >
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
                    <ThemedText style={[styles.tileKind, { color: kindColor }]} numberOfLines={1}>
                      {KIND_LABEL[def.kind]}
                    </ThemedText>
                    <ThemedText style={styles.tileName} numberOfLines={2}>
                      {def.name}
                    </ThemedText>
                    {def.kind === 'attack' ? (
                      <ThemedText style={styles.tileStats} forceLtr>
                        {def.atk}/{def.def}
                      </ThemedText>
                    ) : (
                      <ThemedText style={styles.tilePosition} numberOfLines={2}>
                        {def.description}
                      </ThemedText>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </LuxuryBackground>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
    paddingHorizontal: SPACE.sm,
    paddingTop: SPACE.xs,
    paddingBottom: SPACE.xs,
    gap: SPACE.xs,
  },
  topBar: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  backButton: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: 'rgba(19,30,47,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, alignItems: 'flex-end', justifyContent: 'center' },
  title: {
    color: SEMANTIC_COLOR.text.primary,
    fontFamily: FONT_FAMILY.bold,
    fontSize: 19,
    lineHeight: 23,
    textAlign: 'right',
  },
  subtitle: {
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 10,
    lineHeight: 13,
    textAlign: 'right',
  },
  statusBar: {
    height: 46,
    flexDirection: 'row',
    gap: SPACE.xs,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.xs,
    alignItems: 'center',
  },
  statusCell: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 0 },
  statusLabel: {
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 9,
    lineHeight: 12,
    textAlign: 'center',
  },
  phaseText: {
    color: SEMANTIC_COLOR.text.primary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  lpOpponent: {
    color: SEMANTIC_COLOR.status.danger,
    fontFamily: FONT_FAMILY.latinBold,
    fontSize: 19,
    lineHeight: 21,
  },
  lpPlayer: {
    color: SEMANTIC_COLOR.status.success,
    fontFamily: FONT_FAMILY.latinBold,
    fontSize: 19,
    lineHeight: 21,
  },
  winnerBanner: {
    height: 28,
    backgroundColor: COLOR.goldFill,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.accent.primary,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  winnerText: {
    color: SEMANTIC_COLOR.accent.primary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'center',
  },
  fieldViewport: {
    flex: 1,
    minHeight: 0,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.md,
    backgroundColor: SEMANTIC_COLOR.background.arena,
    overflow: 'hidden',
  },
  zoomToolbar: {
    height: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    zIndex: 5,
  },
  zoomHint: {
    flex: 1,
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 9,
    lineHeight: 12,
    textAlign: 'right',
  },
  zoomControls: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
  zoomPercent: {
    color: SEMANTIC_COLOR.accent.primary,
    fontFamily: FONT_FAMILY.latinBold,
    fontSize: 11,
    lineHeight: 13,
  },
  zoomResetButton: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: SEMANTIC_COLOR.surface.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldClip: { flex: 1, minHeight: 0, overflow: 'hidden' },
  fieldGestureRoot: { flex: 1, minHeight: 0 },
  fieldCanvas: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: SPACE.xs,
    paddingVertical: SPACE.xs,
    gap: SPACE.xs,
  },
  zoneTitle: {
    height: 15,
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 10,
    lineHeight: 14,
    textAlign: 'right',
  },
  zoneRow: { flexDirection: 'row', gap: SPACE.xs, minHeight: 0 },
  supportRow: { flex: 0.88 },
  attackRow: { flex: 1.12 },
  divider: {
    height: 20,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(57,230,208,0.05)',
  },
  dividerText: {
    color: SEMANTIC_COLOR.accent.primary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 9,
    lineHeight: 12,
    textAlign: 'center',
  },
  tile: {
    flex: 1,
    height: '100%',
    minHeight: 0,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 2,
    paddingVertical: 3,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    overflow: 'hidden',
  },
  tileEmpty: {
    borderStyle: 'dashed',
    backgroundColor: 'transparent',
  },
  tileEmptyText: {
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 9,
    lineHeight: 12,
    textAlign: 'center',
  },
  tileFaceDown: {
    backgroundColor: SEMANTIC_COLOR.surface.raised,
    borderColor: SEMANTIC_COLOR.accent.secondary,
  },
  tileFaceDownText: {
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 9,
    lineHeight: 12,
    textAlign: 'center',
  },
  tileDefense: { opacity: 0.78 },
  tileSelected: {
    borderColor: SEMANTIC_COLOR.border.active,
    borderWidth: 2,
    backgroundColor: COLOR.goldFill,
  },
  tileTargetable: { borderColor: SEMANTIC_COLOR.status.danger },
  tileKind: {
    fontSize: 8,
    lineHeight: 10,
    fontFamily: FONT_FAMILY.semibold,
    textAlign: 'center',
  },
  tileName: {
    textAlign: 'center',
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 10,
    lineHeight: 13,
    color: SEMANTIC_COLOR.text.primary,
  },
  tileStats: {
    fontFamily: FONT_FAMILY.latinBold,
    fontSize: 13,
    lineHeight: 15,
    color: SEMANTIC_COLOR.text.primary,
  },
  tilePosition: {
    fontSize: 8,
    lineHeight: 10,
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.regular,
    textAlign: 'center',
  },
  panel: {
    minHeight: 54,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.xs,
    gap: SPACE.xs,
    justifyContent: 'center',
  },
  panelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE.xs,
    alignItems: 'center',
  },
  panelHint: {
    color: SEMANTIC_COLOR.accent.primary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'right',
  },
  actionButton: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.xs,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    backgroundColor: SEMANTIC_COLOR.surface.raised,
    borderRadius: RADIUS.pill,
    paddingVertical: 5,
    paddingHorizontal: SPACE.md,
  },
  actionButtonText: {
    color: SEMANTIC_COLOR.text.primary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  directButton: { borderColor: SEMANTIC_COLOR.status.danger },
  phaseButton: {
    flex: 1,
    minWidth: 150,
    backgroundColor: SEMANTIC_COLOR.accent.primary,
    borderColor: SEMANTIC_COLOR.accent.primary,
    justifyContent: 'center',
  },
  phaseButtonText: {
    color: SEMANTIC_COLOR.text.inverse,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  newDuelButton: { width: 38, paddingHorizontal: 0 },
  logBox: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
  },
  logTitle: {
    color: SEMANTIC_COLOR.accent.primary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 10,
    lineHeight: 13,
  },
  logLines: { flex: 1, justifyContent: 'center' },
  logLine: {
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 9,
    lineHeight: 12,
    textAlign: 'right',
  },
  handSection: {
    height: 112,
    borderWidth: 1,
    borderColor: SEMANTIC_COLOR.border.subtle,
    borderRadius: RADIUS.sm,
    backgroundColor: 'rgba(19,30,47,0.94)',
    paddingHorizontal: SPACE.xs,
    paddingTop: 3,
    paddingBottom: SPACE.xs,
  },
  handHeader: {
    height: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  handTitle: {
    color: SEMANTIC_COLOR.text.primary,
    fontFamily: FONT_FAMILY.semibold,
    fontSize: 11,
    lineHeight: 14,
  },
  handHint: {
    flex: 1,
    color: SEMANTIC_COLOR.text.secondary,
    fontFamily: FONT_FAMILY.regular,
    fontSize: 9,
    lineHeight: 12,
    textAlign: 'right',
  },
  handRow: {
    flexDirection: 'row',
    gap: SPACE.xs,
    alignItems: 'stretch',
    paddingVertical: 2,
  },
  handCard: {
    width: 68,
    height: 84,
    borderWidth: 1,
    backgroundColor: SEMANTIC_COLOR.surface.default,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 3,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    overflow: 'hidden',
  },
});
