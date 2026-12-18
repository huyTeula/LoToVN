import { useCallback, useRef } from 'react';
import { useApp } from '../store/AppContext';

export function useSound() {
  const { soundEnabled, voiceEnabled, volume } = useApp();
  const audioCtxRef = useRef<AudioContext | null>(null);

  const getAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new Ctor();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const playTone = useCallback(
    (freq: number, durationSec: number, type: OscillatorType = 'sine', delay = 0) => {
      if (!soundEnabled || volume <= 0) return;
      const ctx = getAudioContext();
      if (!ctx) return;

      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18 * volume, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + durationSec + 0.02);
    },
    [soundEnabled, volume, getAudioContext]
  );

  const playCallPing = useCallback(() => {
    playTone(587.33, 0.14, 'triangle', 0);
    playTone(880, 0.18, 'sine', 0.08);
  }, [playTone]);

  const playMarkTick = useCallback(() => {
    playTone(520, 0.09, 'sine', 0);
  }, [playTone]);

  const playErrorBuzz = useCallback(() => {
    playTone(190, 0.14, 'sawtooth', 0);
    playTone(150, 0.16, 'sawtooth', 0.08);
  }, [playTone]);

  const playVictoryFanfare = useCallback(() => {
    playTone(523.25, 0.2, 'triangle', 0);
    playTone(659.25, 0.2, 'triangle', 0.12);
    playTone(783.99, 0.22, 'triangle', 0.24);
    playTone(1046.5, 0.45, 'triangle', 0.36);
  }, [playTone]);

  /**
   * Đọc số lô tô và câu vè bằng Web Speech API (ưu tiên giọng vi-VN).
   */
  const speakNumber = useCallback(
    (num: number, rhyme?: string) => {
      if (!voiceEnabled || volume <= 0) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

      try {
        window.speechSynthesis.cancel();
        const text = rhyme ? `Số ${num}. ${rhyme}` : `Số ${num}`;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'vi-VN';
        utterance.rate = 1.02;
        utterance.volume = Math.max(0, Math.min(1, volume));

        const voices = window.speechSynthesis.getVoices();
        const viVoice = voices.find((v) =>
          v.lang.toLowerCase().startsWith('vi')
        );
        if (viVoice) {
          utterance.voice = viVoice;
        }
        window.speechSynthesis.speak(utterance);
      } catch {
        // Trình duyệt không hỗ trợ SpeechSynthesis hoặc bị chặn autoplay
      }
    },
    [voiceEnabled, volume]
  );

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  return {
    playCallPing,
    playMarkTick,
    playErrorBuzz,
    playVictoryFanfare,
    speakNumber,
    stopSpeech,
  };
}
