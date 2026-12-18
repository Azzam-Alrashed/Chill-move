import { useEffect, useState } from 'react';
import { GestureResponderEvent, Image, ImageLoadEvent, LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

interface Props {
  uri: string;
  enabled: boolean;
  onTap: (x: number, y: number) => void; // 0–1, relative to the image content
}

type Size = { w: number; h: number };

/**
 * Live frame that, while takeover is on, turns taps into normalized image coordinates.
 * Accounts for resizeMode="contain" letterboxing so taps map to the host screen, not the view.
 *
 * The image size comes from each frame's onLoad (no extra decode), and is only stored when it
 * changes, so a host resolution change re-maps taps. If the size is unknown, taps are refused
 * visibly instead of being dropped.
 */
export function TakeoverFrame({ uri, enabled, onTap }: Props) {
  const [box, setBox] = useState<Size>({ w: 0, h: 0 });
  const [img, setImg] = useState<Size>();
  const [failed, setFailed] = useState(false);
  const [pulse, setPulse] = useState<{ x: number; y: number }>();
  const [refused, setRefused] = useState(false);

  useEffect(() => { if (!pulse) return; const t = setTimeout(() => setPulse(undefined), 350); return () => clearTimeout(t); }, [pulse]);
  useEffect(() => { if (!refused) return; const t = setTimeout(() => setRefused(false), 1500); return () => clearTimeout(t); }, [refused]);

  const onLayout = (e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const onLoad = (e: ImageLoadEvent) => {
    const { width, height } = e.nativeEvent.source ?? {};
    if (!width || !height) return setFailed(true);
    setFailed(false);
    setImg(prev => (prev && prev.w === width && prev.h === height ? prev : { w: width, h: height }));
  };

  const onPress = (e: GestureResponderEvent) => {
    if (!img || !box.w || !box.h) { setRefused(true); return; }
    const scale = Math.min(box.w / img.w, box.h / img.h);
    const cw = img.w * scale, ch = img.h * scale;
    const ox = (box.w - cw) / 2, oy = (box.h - ch) / 2;
    const { locationX, locationY } = e.nativeEvent;
    const x = (locationX - ox) / cw, y = (locationY - oy) / ch;
    if (x < 0 || x > 1 || y < 0 || y > 1) return; // tap on letterbox bars: deliberately not a click
    setPulse({ x: locationX, y: locationY });
    onTap(x, y);
  };

  const cantMap = enabled && (failed || refused || !img);

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      <Image accessible accessibilityRole="image" accessibilityLabel="Live view of the host screen" source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" onLoad={onLoad} onError={() => setFailed(true)} />
      {enabled && <Pressable style={StyleSheet.absoluteFill} onPress={onPress} accessibilityRole="button" accessibilityLabel="Host screen, tap to click" accessibilityHint="Clicks the host computer at the point you tap" />}
      {/* Border as an overlay so it doesn't shrink the layout box the tap math uses. */}
      {enabled && <View pointerEvents="none" style={[StyleSheet.absoluteFill, st.live]} />}
      {pulse && <View pointerEvents="none" style={[st.pulse, { left: pulse.x - 14, top: pulse.y - 14 }]} />}
      {cantMap && (
        <View pointerEvents="none" style={st.banner} accessibilityLiveRegion="polite">
          <Text style={st.bannerText}>{failed ? 'Can’t map taps: frame size unknown' : 'Can’t map taps yet: waiting for a frame'}</Text>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  live: { borderWidth: 2, borderColor: colors.warn, borderRadius: 12 },
  pulse: { position: 'absolute', width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: colors.warn, backgroundColor: 'rgba(255,214,10,0.25)' },
  banner: { position: 'absolute', left: 8, right: 8, bottom: 8, backgroundColor: colors.danger, borderRadius: 8, padding: 6 },
  bannerText: { color: '#fff', fontSize: 12, textAlign: 'center', fontWeight: '600' },
});
