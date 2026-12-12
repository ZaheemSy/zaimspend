import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleProp, StyleSheet, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { Text } from './AppText';
import { colors, radius, shadow, space } from '../theme';
import { Icon } from './Icon';

/**
 * Scrolling page. The app is edge-to-edge, so Android does not shrink the window for the keyboard: the keyboard
 * would cover the bottom of a form and the page could not scroll to it. While the keyboard is up the page gets
 * that much room at the bottom, and the field being typed in is scrolled above the keyboard.
 */
export function Screen({ children, padded = true }: { children: React.ReactNode; padded?: boolean }) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const [kb, setKb] = useState(0);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => {
      setKb(e.endCoordinates.height);
      const keyboardTop = e.endCoordinates.screenY;
      const input = TextInput.State.currentlyFocusedInput() as any;
      // After the extra room is laid out, lift the focused field above the keyboard if it is under it.
      setTimeout(() => {
        input?.measureInWindow?.((_x: number, y: number, _w: number, h: number) => {
          const over = y + h + 24 - keyboardTop;
          if (over > 0) ref.current?.scrollTo({ y: offset.current + over, animated: true });
        });
      }, 60);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKb(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <ScrollView
      ref={ref}
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: padded ? space.lg : 0, paddingBottom: 48 + kb }}
      keyboardShouldPersistTaps="handled"
      onScroll={e => {
        offset.current = e.nativeEvent.contentOffset.y;
      }}
      scrollEventThrottle={32}>
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.section}>{children}</Text>
      {right}
    </View>
  );
}

type ButtonKind = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  loading,
  style,
  icon,
  color,
}: {
  title: string;
  onPress: () => void;
  icon?: string;
  /** Overrides the background of a primary button (e.g. cash in green / cash out red). */
  color?: string;
  kind?: ButtonKind;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = {
    primary: color ?? colors.primary,
    secondary: colors.primarySoft,
    danger: colors.dangerSoft,
    ghost: 'transparent',
  }[kind];
  const fg = {
    primary: '#FFFFFF',
    secondary: colors.primaryDark,
    danger: colors.danger,
    ghost: colors.primary,
  }[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {icon ? (
            <View style={{ marginRight: 8 }}>
              <Icon name={icon} size={18} color={fg} />
            </View>
          ) : null}
          <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Chip({
  label,
  icon,
  selected,
  onPress,
  color,
  dashed,
}: {
  label: string;
  icon?: string;
  selected?: boolean;
  onPress: () => void;
  color?: string;
  dashed?: boolean;
}) {
  const accent = color ?? colors.primary;
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        dashed && { borderStyle: 'dashed', borderColor: colors.faint },
        selected && { backgroundColor: accent, borderColor: accent },
      ]}>
      {icon ? (
        <View style={styles.chipIcon}>
          <Icon name={icon} size={15} color={selected ? '#FFFFFF' : accent} />
        </View>
      ) : null}
      <Text style={[styles.chipText, selected && { color: '#FFFFFF' }]}>{label}</Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={colors.faint} style={[styles.input, style]} {...rest} />
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  right,
  onPress,
  icon,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  icon?: string;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      {icon ? (
        <View style={styles.rowIcon}>
          <Icon name={icon} size={20} color={colors.primary} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={20} color={colors.faint} /> : null)}
    </Pressable>
  );
}

/** Rounded search box with a clear (x) button. */
export function SearchBar({
  value,
  onChange,
  placeholder = 'Search',
  style,
}: {
  value: string;
  onChange: (t: string) => void;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.search, style]}>
      <Icon name="search" size={18} color={colors.faint} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        style={styles.searchInput}
        returnKeyType="search"
        autoCorrect={false}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} hitSlop={10} accessibilityLabel="Clear search">
          <Icon name="x" size={18} color={colors.sub} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Case-insensitive "contains" for search boxes. */
export const matches = (text: string | null | undefined, query: string) =>
  !query.trim() || (text ?? '').toLowerCase().includes(query.trim().toLowerCase());

export function Empty({ icon, title, text }: { icon: string; title: string; text?: string }) {
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={40} color={colors.faint} strokeWidth={1.6} />
      <Text style={styles.emptyTitle}>{title}</Text>
      {text ? <Text style={styles.emptyText}>{text}</Text> : null}
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
      <ActivityIndicator color={colors.primary} size="large" />
    </View>
  );
}

export const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
    ...shadow,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space.lg,
    marginBottom: space.sm + 2,
  },
  section: { fontSize: 18, fontWeight: '800', color: colors.text },
  button: {
    minHeight: 50,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    overflow: 'hidden',
  },
  buttonText: { fontSize: 16, fontWeight: '700' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    marginRight: 8,
    marginBottom: 8,
  },
  chipIcon: { marginRight: 6 },
  chipText: { fontSize: 14, color: colors.text, fontWeight: '600' },
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
    backgroundColor: '#FFFDFB',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: space.lg,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  rowTitle: { fontSize: 16, color: colors.text, fontWeight: '600' },
  rowSub: { fontSize: 13, color: colors.sub, marginTop: 2 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: 10, marginLeft: 8 },
  empty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 12 },
  emptyText: { fontSize: 14, color: colors.sub, marginTop: 6, textAlign: 'center' },
});
