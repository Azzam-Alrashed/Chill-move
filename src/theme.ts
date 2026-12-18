import { StyleSheet } from 'react-native';

export const colors = { bg: '#000', card: '#1c1c1e', text: '#fff', muted: '#8e8e93', accent: '#0a84ff', ok: '#30d158', warn: '#ffd60a', danger: '#ff453a' };

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 16 },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 14, marginBottom: 10 },
  title: { color: colors.text, fontSize: 17, fontWeight: '600', marginBottom: 4 },
  text: { color: colors.text, fontSize: 15 },
  muted: { color: colors.muted, fontSize: 13 },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 10, padding: 12, marginBottom: 12, fontSize: 15 },
  button: { backgroundColor: colors.accent, borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 8 },
  smallButton: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16, marginLeft: 8 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginVertical: 8 },
  frame: { aspectRatio: 16 / 10, backgroundColor: colors.card, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
