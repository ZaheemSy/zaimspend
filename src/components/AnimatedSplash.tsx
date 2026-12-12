import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import LottieView from 'lottie-react-native';
import { colors } from '../theme';

/** The logo reveal is 132 frames at 60 fps (~2.2 s). If onAnimationFinish never fires, carry on anyway. */
const FALLBACK_MS = 3500;
const FADE_MS = 300;

type Props = {
  /** Called once the logo reveal has played to the end. */
  onAnimationDone: () => void;
  /** When true, the splash fades out and then calls onHidden. */
  hide: boolean;
  onHidden: () => void;
};

/** Animated splash (src/assets/lottie/spendox_logo_reveal.json), drawn over the app; same background and website line as the native splash. */
export function AnimatedSplash({ onAnimationDone, hide, onHidden }: Props) {
  const opacity = useRef(new Animated.Value(1)).current;
  const doneRef = useRef(false);

  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onAnimationDone();
  };

  useEffect(() => {
    const t = setTimeout(finish, FALLBACK_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hide) return;
    Animated.timing(opacity, { toValue: 0, duration: FADE_MS, useNativeDriver: true }).start(() => onHidden());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hide]);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, { opacity }]} pointerEvents={hide ? 'none' : 'auto'}>
      <View style={styles.box}>
        <LottieView
          source={require('../assets/lottie/spendox_logo_reveal.json')}
          autoPlay
          loop={false}
          resizeMode="contain"
          style={StyleSheet.absoluteFill}
          onAnimationFinish={finish}
        />
      </View>
      <Text style={styles.url}>www.zaheem.is-a.dev</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', zIndex: 10, elevation: 10 },
  // Size of the logo animation (square). Smaller number = smaller logo.
  box: { width: 230, aspectRatio: 1 },
  url: { position: 'absolute', bottom: 54, fontSize: 14, color: colors.sub },
});
