import { Stack } from 'expo-router';

export default function AlbaranesProveedorLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="lote/[loteId]" />
      <Stack.Screen name="albaran/[albaranId]" />
    </Stack>
  );
}
