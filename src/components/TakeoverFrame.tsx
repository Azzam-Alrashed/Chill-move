import { useEffect, useState } from 'react';
import { GestureResponderEvent, Image, LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import { colors } from '../theme';

interface Props {
  uri: string;
  enabled: boolean;
  onTap: (x: number, y: number) => void; // 0–1, relative to the image content
}

/**
 * Live frame that, while takeover is on, turns taps into normalized image coordinates.
 * Accounts for resizeMode="contain" letterboxing so taps map to the host screen, not the view.
 */
export function TakeoverFrame({ uri, enabled, onTap }: Props) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [img, setImg] = useState<{ w: number; h: number }>();
  const [pulse, setPulse] = useState<{ x: number; y: number }>();

  // Frame size rarely changes; only measure until known.
  useEffect(() => { if (!img) Image.getSize(uri, (w, h) => setImg({ w, h }), () => {}); }, [uri, img]);
  useEffect(() => { if (!pulse) return; const t = setTimeout(() => setPulse(undefined), 350); return () => clearTimeout(t); }, [pulse]);

  const onLayout = (e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const onPress = (e: GestureResponderEvent) => {
    if (!img || !box.w) return;
    const scale = Math.min(box.w / img.w, box.h / img.h);
    const cw = img.w * scale, ch = img.h * scale;
    const ox = (box.w - cw) / 2, oy = (box.h - ch) / 2;
    const { locationX, locationY } = e.nativeEvent;
    const x = (locationX - ox) / cw, y = (locationY - oy) / ch;
    if (x < 0 || x > 1 || y < 0 || y > 1) return; // tap on letterbox bars
    setPulse({ x: locationX, y: locationY });
    onTap(x, y);
  };

  return (
    <View style={[StyleSheet.absoluteFill, enabled && st.live]} onLayout={onLayout}>
      <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
      {enabled && <Pressable style={StyleSheet.absoluteFill} onPress={onPress} accessibilityLabel="Tap to click on the host screen" />}
      {pulse && <View pointerEvents="none" style={[st.pulse, { left: pulse.x - 14, top: pulse.y - 14 }]} />}
    </View>
  );
}

const st = StyleSheet.create({
  live: { borderWidth: 2, borderColor: colors.warn, borderRadius: 12 },
  pulse: { position: 'absolute', width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: colors.warn, backgroundColor: 'rgba(255,214,10,0.25)' },
});
