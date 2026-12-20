// Android-only extras: fingerprint / screen-lock check and sharing a file (DevicePlugin.java).
import { Capacitor, registerPlugin } from "@capacitor/core";

interface DevicePlugin {
  biometricAvailable(): Promise<{ available: boolean }>;
  authenticate(o: { title: string }): Promise<{ ok: boolean; error?: string }>;
  shareFile(o: { name: string; text: string }): Promise<void>;
}

export const isAndroid = Capacitor.getPlatform() === "android";
export const Device = registerPlugin<DevicePlugin>("Device");

export async function biometricAvailable() {
  if (!isAndroid) return false;
  try {
    return (await Device.biometricAvailable()).available;
  } catch {
    return false;
  }
}
