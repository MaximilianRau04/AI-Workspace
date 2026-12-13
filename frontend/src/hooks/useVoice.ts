import { useState, useRef, useCallback, useEffect } from "react";
import { tts, stt } from "../api/voice";
import { splitForSpeech } from "../utils/speech";

/** Plays one blob on the given element; resolves when it ends or is aborted, rejects if playback fails. */
function playBlob(
  audio: HTMLAudioElement,
  blob: Blob,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const finish = (err?: unknown) => {
      signal.removeEventListener("abort", onAbort);
      audio.onended = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => finish();
    if (signal.aborted) return finish();
    signal.addEventListener("abort", onAbort);
    audio.onended = () => finish();
    audio.onerror = () => finish(new Error("Audio playback failed"));
    audio.src = url;
    audio.play().catch(finish);
  });
}

interface UseVoiceReturn {
  speakingId: number | null;
  speak: (id: number, text: string) => Promise<void>;
  isRecording: boolean;
  toggleRecording: (onResult: (text: string) => void) => void;
}

export function useVoice(): UseVoiceReturn {
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const speakAbortRef = useRef<AbortController | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);

  function getAudioCtx(): AudioContext {
    if (!audioCtxRef.current) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const Ctx =
        window.AudioContext ||
        ((window as any).webkitAudioContext as typeof AudioContext);
      audioCtxRef.current = new Ctx();
    }
    return audioCtxRef.current;
  }

  function beep(
    frequency: number,
    duration: number,
    type: OscillatorType = "sine",
    volume = 0.3,
  ): void {
    try {
      const ctx = getAudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, ctx.currentTime);
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + duration);
    } catch {
      /* silent */
    }
  }

  function playStartSound(): void {
    beep(440, 0.08);
    setTimeout(() => beep(660, 0.12), 80);
  }
  function playStopSound(): void {
    beep(660, 0.08);
    setTimeout(() => beep(440, 0.12), 80);
  }

  const stopSpeaking = useCallback(() => {
    speakAbortRef.current?.abort();
    speakAbortRef.current = null;
    setSpeakingId(null);
  }, []);

  useEffect(() => stopSpeaking, [stopSpeaking]);

  const speak = useCallback(
    async (id: number, text: string): Promise<void> => {
      const wasPlayingSameId = speakingId === id;
      stopSpeaking();
      if (wasPlayingSameId) return;

      const chunks = splitForSpeech(text);
      if (!chunks.length) return;

      const controller = new AbortController();
      speakAbortRef.current = controller;
      const { signal } = controller;
      // One element for all chunks, created before any await, so browsers
      // that tie autoplay to the click (Safari) keep allowing it.
      const audio = new Audio();
      signal.addEventListener("abort", () => audio.pause());
      setSpeakingId(id);

      const fetchChunk = (i: number): Promise<Blob> => {
        const p = tts(chunks[i], signal);
        p.catch(() => undefined); // the loop awaits it; this only avoids an unhandled rejection after a stop
        return p;
      };

      try {
        let next = fetchChunk(0);
        for (let i = 0; i < chunks.length; i++) {
          const blob = await next;
          // Fetch the next chunk while this one plays.
          if (i + 1 < chunks.length) next = fetchChunk(i + 1);
          if (signal.aborted) return;
          await playBlob(audio, blob, signal);
        }
      } catch {
        /* aborted or TTS failed: just stop */
      } finally {
        if (speakAbortRef.current === controller) {
          speakAbortRef.current = null;
          setSpeakingId(null);
        }
      }
    },
    [speakingId, stopSpeaking],
  );

  const startRecording = useCallback(
    async (onResult: (text: string) => void): Promise<void> => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        return;
      }

      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e: BlobEvent) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        try {
          const data = await stt(blob);
          if (data.text) onResult(data.text);
        } catch {
          /* silent */
        }
        setIsRecording(false);
      };

      playStartSound();
      recorder.start();
      setIsRecording(true);
    },
    [],
  );

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current) {
      playStopSound();
      mediaRecorderRef.current.stop();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleRecording = useCallback(
    (onResult: (text: string) => void) => {
      if (isRecording && mediaRecorderRef.current) {
        stopRecording();
      } else {
        void startRecording(onResult);
      }
    },
    [isRecording, startRecording, stopRecording],
  );

  return { speakingId, speak, isRecording, toggleRecording };
}
