import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';

/**
 * How much to lift a pop-up (centred box or bottom sheet) so the keyboard does not cover it. Works whether or not Android already
 * shrinks the window for the keyboard: only the part of the keyboard the window did not make room for is added.
 * Padding does not change the overlay's own size, so there is no layout loop.
 *
 * `active` = the pop-up is open. While closed nothing is tracked, and each opening starts fresh: a keyboard that was open
 * on the page behind (e.g. for the amount) must not lift the pop-up, because Android may hide it without telling us.
 */
export function useKeyboardLift(active = true) {
  const full = useRef(0); // overlay height with no keyboard
  const now = useRef(0); // overlay height now
  const kb = useRef(0);
  const [padding, setPadding] = useState(0);
  const update = () =>
    setPadding(
      kb.current && Keyboard.isVisible()
        ? Math.max(0, kb.current - Math.max(0, full.current - now.current))
        : 0,
    );
  useEffect(() => {
    kb.current = 0;
    full.current = 0;
    now.current = 0;
    setPadding(0);
    if (!active) return;
    const show = Keyboard.addListener('keyboardDidShow', e => {
      kb.current = e.endCoordinates.height;
      update();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      kb.current = 0;
      update();
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [active]);
  const onLayout = (e: { nativeEvent: { layout: { height: number } } }) => {
    const h = e.nativeEvent.layout.height;
    now.current = h;
    if (!kb.current || h > full.current) full.current = h;
    update();
  };
  return { padding, onLayout };
}
