import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Modal, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import { activate, CODE_LENGTH, CodeCheck, cleanCode, formatUntil } from '../activation';
import { Button } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import type { RootScreenProps } from '../navigation/types';

/** First page on a new phone (and again when a trial code has ended): type a 5-character code. */
export function ActivationScreen({ navigation, route }: RootScreenProps<'Activation'>) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CodeCheck | null>(null);
  const [tried, setTried] = useState('');
  const ended = route.params?.ended;

  const submit = async () => {
    if (code.length < CODE_LENGTH || busy) return;
    setBusy(true);
    try {
      setTried(code);
      setResult(await activate(code));
    } finally {
      setBusy(false);
    }
  };

  const onContinue = () => {
    setResult(null);
    navigation.reset({ index: 0, routes: [{ name: 'Tabs' }] });
  };

  return (
    <View style={s.screen}>
      <Image source={require('../assets/spendox-logo.png')} style={s.logo} resizeMode="contain" />
      <View style={s.badge}>
        <Icon name="lock" size={30} color="#FFFFFF" />
      </View>
      <Text style={s.title}>Activate the app</Text>
      <Text style={s.text}>Enter your 5-character activation code (letters and numbers).</Text>

      {ended ? (
        <View style={s.ended}>
          <Icon name="circle-alert" size={18} color={colors.danger} />
          <Text style={s.endedText}>Your code has ended. Enter a new code to keep using the app.</Text>
        </View>
      ) : null}
      {ended ? (
        <Button
          title="Back up my data"
          icon="hard-drive"
          kind="secondary"
          onPress={() => navigation.navigate('Backup')}
          style={{ alignSelf: 'stretch', marginTop: 10 }}
        />
      ) : null}

      <View style={s.card}>
        <TextInput
          value={code}
          onChangeText={t => setCode(cleanCode(t))}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          keyboardType="visible-password"
          maxLength={CODE_LENGTH}
          placeholder="XXXXX"
          placeholderTextColor={colors.faint}
          onSubmitEditing={submit}
          returnKeyType="done"
          style={s.input}
        />
        <View style={s.dots}>
          {Array.from({ length: CODE_LENGTH }).map((_, i) => (
            <View key={i} style={[s.dot, i < code.length && s.dotOn]} />
          ))}
        </View>
        <Button
          title="Activate"
          icon="lock-open"
          onPress={submit}
          loading={busy}
          disabled={code.length < CODE_LENGTH}
        />
      </View>

      <ResultModal result={result} code={tried} onClose={() => {
          setResult(null);
          setCode('');
        }}
        onContinue={onContinue} />
    </View>
  );
}

function ResultModal({
  result,
  code,
  onClose,
  onContinue,
}: {
  result: CodeCheck | null;
  code: string;
  onClose: () => void;
  onContinue: () => void;
}) {
  const ok = !!result?.ok;
  return (
    <Modal visible={!!result} transparent animationType="fade" onRequestClose={ok ? onContinue : onClose}>
      <View style={s.overlay}>
        <View style={s.modal}>
          {result ? ok ? <SuccessTick /> : <WrongMark /> : null}
          {result?.ok ? (
            <>
              <Text style={[s.modalTitle, { color: colors.cashIn }]}>Code accepted</Text>
              <Text style={s.codeText}>{result.code}</Text>
              <View style={s.detail}>
                <Text style={s.detailLabel}>{result.info.label}</Text>
                <Text style={s.detailText}>
                  {result.info.until
                    ? `The app can be used till ${formatUntil(result.info.until)}.`
                    : 'The app can be used with no end date.'}
                </Text>
              </View>
              <Button title="Continue" icon="chevron-right" color={colors.cashIn} onPress={onContinue} style={s.modalBtn} />
            </>
          ) : result ? (
            <>
              <Text style={[s.modalTitle, { color: colors.danger }]}>
                {result.reason === 'ended' ? 'This code has ended' : 'Wrong code'}
              </Text>
              <Text style={s.codeText}>{code}</Text>
              <Text style={s.detailText}>
                {result.reason === 'ended' && result.info?.until
                  ? `It could be used till ${formatUntil(result.info.until)}. Enter a new code.`
                  : 'This code is not valid. Check it and try again.'}
              </Text>
              <Button title="Try again" icon="rotate-ccw" color={colors.danger} onPress={onClose} style={s.modalBtn} />
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

/** Green circle pops in, the tick follows, and a soft ring spreads out. */
function SuccessTick() {
  const circle = useRef(new Animated.Value(0)).current;
  const tick = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.spring(circle, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }),
      Animated.parallel([
        Animated.spring(tick, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
        Animated.timing(ring, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]),
    ]).start();
  }, [circle, tick, ring]);
  return (
    <View style={s.markBox}>
      <Animated.View
        style={[
          s.ring,
          {
            borderColor: colors.cashIn,
            opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
          },
        ]}
      />
      <Animated.View style={[s.mark, { backgroundColor: colors.cashIn, transform: [{ scale: circle }] }]}>
        <Animated.View
          style={{
            opacity: tick,
            transform: [
              { scale: tick.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
              { rotate: tick.interpolate({ inputRange: [0, 1], outputRange: ['-45deg', '0deg'] }) },
            ],
          }}>
          <Icon name="check" size={46} color="#FFFFFF" />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** Red circle with a cross that pops in and shakes. */
function WrongMark() {
  const pop = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const step = (v: number) => Animated.timing(shake, { toValue: v, duration: 60, useNativeDriver: true });
    Animated.sequence([
      Animated.spring(pop, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }),
      step(1),
      step(-1),
      step(1),
      step(-1),
      step(0),
    ]).start();
  }, [pop, shake]);
  return (
    <View style={s.markBox}>
      <View style={[s.ring, { borderColor: colors.dangerSoft, borderWidth: 10 }]} />
      <Animated.View
        style={[
          s.mark,
          {
            backgroundColor: colors.danger,
            transform: [{ scale: pop }, { translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-10, 10] }) }],
          },
        ]}>
        <Icon name="x" size={46} color="#FFFFFF" />
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 20, paddingTop: 48, alignItems: 'center' },
  logo: { height: 38, aspectRatio: 900 / 176, marginBottom: 24 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  text: { fontSize: 14, color: colors.sub, textAlign: 'center', marginTop: 8, lineHeight: 20, paddingHorizontal: 12 },
  ended: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: 12,
    marginTop: 16,
    alignSelf: 'stretch',
  },
  endedText: { flex: 1, color: colors.danger, fontSize: 13, fontWeight: '600' },
  card: {
    alignSelf: 'stretch',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 18,
    marginTop: 24,
    ...shadow,
  },
  input: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: 10,
    textAlign: 'center',
    color: colors.text,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 14,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginVertical: 14 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.border },
  dotOn: { backgroundColor: colors.primary },
  overlay: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 24 },
  modal: {
    alignSelf: 'stretch',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 24,
    alignItems: 'center',
  },
  markBox: { width: 120, height: 120, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  ring: { position: 'absolute', width: 96, height: 96, borderRadius: 48, borderWidth: 4 },
  mark: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' },
  modalTitle: { fontSize: 22, fontWeight: '800' },
  codeText: { fontSize: 26, fontWeight: '800', letterSpacing: 6, color: colors.text, marginVertical: 10 },
  detail: { alignItems: 'center' },
  detailLabel: { fontSize: 13, fontWeight: '800', color: colors.cashIn, textTransform: 'uppercase', marginBottom: 4 },
  detailText: { fontSize: 15, color: colors.sub, textAlign: 'center', lineHeight: 21 },
  modalBtn: { alignSelf: 'stretch', marginTop: 20 },
});
