export function haptic(pattern: number | number[] = 12) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try { navigator.vibrate(pattern); } catch {  }
  }
}

export function hapticConfirm() {
  haptic([12, 40, 12]);
}
