export function playNotificationTone(): void {
  try {
    const context = new window.AudioContext();
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    oscillator.frequency.value = 660;
    volume.gain.setValueAtTime(0.0001, context.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.04, context.currentTime + 0.02);
    volume.gain.exponentialRampToValueAtTime(
      0.0001,
      context.currentTime + 0.16,
    );
    oscillator.connect(volume);
    volume.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.17);
    oscillator.onended = () => void context.close();
  } catch {
    // Audio can be unavailable or blocked; message delivery must not depend on it.
  }
}
