import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

import { settings } from "./settings";

const isNative = Capacitor.isNativePlatform();
const native_ = () => isNative && settings().haptics;
let last = 0;

/** A short tap of feedback on Android; silently does nothing on desktop. */
export function tap(strong = false) {
  if (!native_()) return;
  const now = Date.now();
  if (now - last < 40) return; // one buzz per touch, even if several handlers fire
  last = now;
  Haptics.impact({ style: strong ? ImpactStyle.Heavy : ImpactStyle.Medium }).catch(() => navigator.vibrate?.(strong ? 30 : 15));
}

/** Distinct double-buzz for "saved" / success moments. */
export function success() {
  if (!native_()) return;
  last = Date.now();
  Haptics.notification({ type: NotificationType.Success }).catch(() => navigator.vibrate?.([15, 60, 25]));
}

/** Every button, menu option, chip and checkbox gives a light tap when pressed. */
export function installHaptics() {
  if (!isNative) return;
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = (e.target as Element | null)?.closest?.("button, [role=option], input[type=checkbox], a, label.check");
      if (el && !(el as HTMLButtonElement).disabled) tap();
    },
    { capture: true, passive: true }
  );
}
