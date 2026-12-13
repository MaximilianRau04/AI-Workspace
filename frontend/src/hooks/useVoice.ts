import { useState, useRef, useCallback, useEffect } from "react";
import { tts, stt } from "../api/voice";
import { CHUNK_MIN, FIRST_CHUNK_MIN, takeSpeech } from "../utils/speech";

/** Plays one blob on the given element; resolves when it ends or is aborted, rejects if playback fails. */
function playBlob(
  audio: HTMLAudioElement,
  blob: Blob,
  signal: AbortSignal,
): Promise<void> {
  if (blob.size === 0) return Promise.resolve();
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

interface SpeechJob {
  id: number;
  audio: HTMLAudioElement;
  chunks: string[];
  blobs: (Promise<Blob> | undefined)[];
  playing: number; // index of the chunk playing (or next to play)
  consumed: number; // characters of the reply already turned into chunks
  done: boolean; // no more chunks will be added
  wake: (() => void) | null; // resolves the player's wait for more chunks
  controller: AbortController;
}

/** Fetches the playing chunk and the one after it, so the next is ready when this one ends. */
function prefetch(job: SpeechJob): void {
  const last = Math.min(job.playing + 1, job.chunks.length - 1);
  for (let i = job.playing; i <= last; i++) {
    if (job.blobs[i]) continue;
    const blob = tts(job.chunks[i], job.controller.signal);
    blob.catch(() => undefined); // awaited by runJob; avoids an unhandled rejection after a stop
    job.blobs[i] = blob;
  }
}

/** Plays a job's chunks in order, waiting for more until it is done or aborted. */
async function runJob(job: SpeechJob): Promise<void> {
  const { signal } = job.controller;
  const { audio } = job; // created during the user gesture; reused for all chunks
  signal.addEventListener("abort", () => {
    audio.pause();
    job.wake?.();
  });
  try {
    for (; ; job.playing++) {
      while (job.playing >= job.chunks.length && !job.done && !signal.aborted) {
        await new Promise<void>((resolve) => (job.wake = resolve));
        job.wake = null;
      }
      if (signal.aborted || job.playing >= job.chunks.length) return;
      prefetch(job); // guarantees blobs[playing]
      const blob = await job.blobs[job.playing]!;
      if (signal.aborted) return;
      await playBlob(audio, blob, signal);
    }
  } catch {
    /* TTS request or playback failed: stop reading */
  }
}

interface UseVoiceReturn {
  speakingId: number | null;
  speak: (id: number, text: string) => void;
  startSpeaking: (id: number) => void;
  feedSpeech: (id: number, text: string, final?: boolean) => void;
  stopSpeaking: (id?: number) => void;
  isRecording: boolean;
  toggleRecording: (onResult: (text: string) => void) => void;
}

export function useVoice(): UseVoiceReturn {
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const jobRef = useRef<SpeechJob | null>(null);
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

  /** Stops reading; with an id, only if that message is the one being read. */
  const stopSpeaking = useCallback((id?: number) => {
    if (!jobRef.current || (id !== undefined && jobRef.current.id !== id))
      return;
    jobRef.current.controller.abort();
    jobRef.current = null;
    setSpeakingId(null);
  }, []);

  useEffect(() => () => stopSpeaking(), [stopSpeaking]);

  /** Starts an empty speech job for `id`; fill it with feedSpeech. */
  const startSpeaking = useCallback(
    (id: number): void => {
      stopSpeaking();
      const job: SpeechJob = {
        id,
        audio: new Audio(),
        chunks: [],
        blobs: [],
        playing: 0,
        consumed: 0,
        done: false,
        wake: null,
        controller: new AbortController(),
      };
      jobRef.current = job;
      setSpeakingId(id);
      void runJob(job).finally(() => {
        if (jobRef.current === job) {
          jobRef.current = null;
          setSpeakingId(null);
        }
      });
    },
    [stopSpeaking],
  );

  /** Queues what is new in `text` (the full reply so far); `final` queues the rest and ends the job. */
  const feedSpeech = useCallback(
    (id: number, text: string, final = false): void => {
      const job = jobRef.current;
      if (!job || job.id !== id || job.done) return;
      const min = job.chunks.length ? CHUNK_MIN : FIRST_CHUNK_MIN;
      const { chunks, consumed } = takeSpeech(
        text.slice(job.consumed),
        final,
        min,
      );
      job.consumed += consumed;
      job.chunks.push(...chunks);
      job.done = final;
      prefetch(job);
      job.wake?.();
    },
    [],
  );

  /** Play button: reads a finished reply, or stops it if it is already playing. */
  const speak = useCallback(
    (id: number, text: string): void => {
      if (speakingId === id) return stopSpeaking();
      startSpeaking(id);
      feedSpeech(id, text, true);
    },
    [speakingId, stopSpeaking, startSpeaking, feedSpeech],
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

  return {
    speakingId,
    speak,
    startSpeaking,
    feedSpeech,
    stopSpeaking,
    isRecording,
    toggleRecording,
  };
}
