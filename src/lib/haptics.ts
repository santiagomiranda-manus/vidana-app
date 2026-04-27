type HapticKind = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';

const PATTERNS: Record<HapticKind, number | number[]> = {
  light: 8,
  medium: 15,
  heavy: 25,
  success: [10, 40, 20],
  warning: [20, 40, 20],
  error: [30, 30, 30, 30, 30],
};

export async function haptic(kind: HapticKind = 'light') {
  if (typeof window === 'undefined') return;

  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    try {
      const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
      if (kind === 'success' || kind === 'warning' || kind === 'error') {
        await Haptics.notification({
          type: kind === 'success' ? NotificationType.Success : kind === 'warning' ? NotificationType.Warning : NotificationType.Error,
        });
      } else {
        await Haptics.impact({
          style: kind === 'light' ? ImpactStyle.Light : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Heavy,
        });
      }
      return;
    } catch {
      // fall through to web vibrate
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try { navigator.vibrate(PATTERNS[kind]); } catch {}
  }
}
