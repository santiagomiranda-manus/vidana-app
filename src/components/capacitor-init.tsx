'use client';

import { useEffect } from 'react';

export function CapacitorInit() {
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (!cap?.isNativePlatform?.()) return;

    (async () => {
      try {
        const [{ StatusBar, Style }, { SplashScreen }] = await Promise.all([
          import('@capacitor/status-bar'),
          import('@capacitor/splash-screen'),
        ]);
        await StatusBar.setStyle({ style: Style.Light }).catch(() => {});
        await SplashScreen.hide().catch(() => {});
      } catch {}

      try {
        const { PushNotifications } = await import('@capacitor/push-notifications');
        const perm = await PushNotifications.checkPermissions();
        if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
          const req = await PushNotifications.requestPermissions();
          if (req.receive === 'granted') await PushNotifications.register();
        } else if (perm.receive === 'granted') {
          await PushNotifications.register();
        }
      } catch {}
    })();
  }, []);

  return null;
}
