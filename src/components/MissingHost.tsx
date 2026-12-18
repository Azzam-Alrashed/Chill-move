import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { s } from '../theme';

/** Shown when a screen is opened for a host that isn't paired on this phone. */
export function MissingHost() {
  return (
    <View style={[s.screen, { justifyContent: 'center' }]}>
      <Text style={[s.title, { textAlign: 'center' }]}>Host not found</Text>
      <Text style={[s.muted, { textAlign: 'center', marginBottom: 16 }]}>
        This host isn’t paired on this phone anymore. It may have been removed, or the link is out of date.
      </Text>
      <Pressable accessibilityRole="button" style={s.button} onPress={() => (router.canDismiss() ? router.dismissAll() : router.replace('/'))}>
        <Text style={s.buttonText}>Back to hosts</Text>
      </Pressable>
    </View>
  );
}
