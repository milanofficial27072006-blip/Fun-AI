import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Square, Volume2, X } from 'lucide-react';
import type { LanguagePreference, PersonalityMode, VoiceName } from '../shared/config';

interface VoiceModalProps {
  open: boolean;
  onClose: () => void;
  voiceName: VoiceName;
  speechSpeed: number;
  personality: PersonalityMode;
  language: LanguagePreference;
  getIdToken: () => Promise<string | null>;
}

type VoiceStatus = 'idle' | 'connecting' | 'connected' | 'error' | 'mic_denied';

interface TranscriptLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

function pcmFloat32ToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export const VoiceModal: React.FC<VoiceModalProps> = ({
  open,
  onClose,
  voiceName,
  speechSpeed,
  personality,
  language,
  getIdToken,
}) => {
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptLine[]>([]);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [fallbackInput, setFallbackInput] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mutedRef = useRef(false);
  const speedRef = useRef(speechSpeed);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    speedRef.current = speechSpeed;
  }, [speechSpeed]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already ended
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setIsAiSpeaking(false);
  }, []);

  const cleanupSession = useCallback(() => {
    stopPlaybackQueue();
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setStatus('idle');
    setIsAiSpeaking(false);
  }, [stopPlaybackQueue]);

  useEffect(() => {
    if (!open) {
      cleanupSession();
      setTranscripts([]);
      setErrorMessage(null);
      setMuted(false);
    }
    return () => {
      cleanupSession();
    };
  }, [open, cleanupSession]);

  const appendTranscript = useCallback((role: 'user' | 'assistant', chunk: string) => {
    if (!chunk.trim()) return;
    setTranscripts((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: `${last.text}${last.text.endsWith(' ') || chunk.startsWith(' ') ? '' : ' '}${chunk}`.trim(),
        };
        return updated;
      }
      return [...prev.slice(-24), { id: `${Date.now()}_${Math.random()}`, role, text: chunk.trim() }];
    });
  }, []);

  const playPcmChunk = useCallback((base64Data: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const samples = base64ToFloat32Pcm(base64Data);
    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = Math.max(0.75, Math.min(1.5, speedRef.current || 1));
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration / src.playbackRate.value;

    activeSourcesRef.current.add(src);
    setIsAiSpeaking(true);
    src.onended = () => {
      activeSourcesRef.current.delete(src);
      if (activeSourcesRef.current.size === 0) {
        setIsAiSpeaking(false);
      }
    };
    src.start(startAt);
  }, []);

  const startVoiceSession = async () => {
    cleanupSession();
    setErrorMessage(null);
    setStatus('connecting');

    let micStream: MediaStream | null = null;
    let micDenied = false;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        micDenied = true;
      } else {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
    } catch {
      micDenied = true;
    }

    if (micDenied) {
      setStatus('mic_denied');
      setErrorMessage(
        'Microphone access was denied or unavailable. Type below to receive live spoken replies.'
      );
    }

    try {
      const token = await getIdToken();
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        voice: voiceName,
        personality,
        language,
      });
      if (token) qs.set('token', token);

      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live?${qs.toString()}`);
      wsRef.current = ws;

      const outputCtx = new AudioContext({ sampleRate: 24000 });
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      ws.onopen = () => {
        if (micStream) {
          mediaStreamRef.current = micStream;
          const inputCtx = new AudioContext({ sampleRate: 16000 });
          inputCtxRef.current = inputCtx;
          const source = inputCtx.createMediaStreamSource(micStream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          source.connect(processor);
          processor.connect(inputCtx.destination);

          processor.onaudioprocess = (event) => {
            if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
            const channel = event.inputBuffer.getChannelData(0);
            const base64 = pcmFloat32ToBase64(channel);
            ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
          };
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string);
          if (msg.type === 'status') {
            if (msg.status === 'connected') {
              setStatus(micDenied ? 'mic_denied' : 'connected');
            } else if (msg.status === 'closed') {
              setStatus('idle');
            }
          } else if (msg.type === 'audio' && typeof msg.data === 'string') {
            playPcmChunk(msg.data);
          } else if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
            appendTranscript('user', msg.text);
          } else if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
            appendTranscript('assistant', msg.text);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
          } else if (msg.type === 'error' && typeof msg.message === 'string') {
            setErrorMessage(msg.message);
            setStatus('error');
          }
        } catch {
          // ignore malformed frame
        }
      };

      ws.onerror = () => {
        setErrorMessage('Could not establish live voice connection. Please try again.');
        setStatus('error');
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          setIsAiSpeaking(false);
        }
      };
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to start voice conversation.');
      setStatus('error');
    }
  };

  const handleSendTextToLive = () => {
    const text = fallbackInput.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text }));
    appendTranscript('user', text);
    setFallbackInput('');
  };

  if (!open) return null;

  const isActive = status === 'connected' || status === 'connecting' || status === 'mic_denied';

  const statusLabel =
    status === 'connecting'
      ? 'Connecting...'
      : isAiSpeaking
        ? 'FUN AI is speaking'
        : status === 'connected'
          ? muted
            ? 'Microphone muted'
            : 'Listening'
          : status === 'mic_denied'
            ? 'Text-to-voice active'
            : status === 'error'
              ? 'Connection error'
              : 'Ready';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="relative flex w-full max-w-md flex-col overflow-hidden rounded-lg border border-[#E5E5E5] bg-[#FFFFFF] dark:border-[#262626] dark:bg-[#141414]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E5E5] px-5 py-3.5 dark:border-[#262626]">
          <div>
            <h2 className="text-sm font-semibold text-[#171717] dark:text-[#F5F5F5]">
              Voice Conversation
            </h2>
            <p className="text-xs text-[#737373] tabular-nums">
              {voiceName} · {speedRef.current.toFixed(2).replace(/\.00$/, '')}x
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice assistant"
            className="rounded-md p-1.5 text-[#737373] transition-colors hover:bg-[#F5F5F5] hover:text-[#171717] dark:hover:bg-[#262626] dark:hover:text-[#F5F5F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Minimal Voice Control Stage */}
        <div className="flex flex-col items-center px-6 py-8">
          <div className="relative flex h-28 w-28 items-center justify-center">
            {(status === 'connected' || isAiSpeaking) && (
              <div className="absolute inset-0 rounded-full border border-[#171717]/25 dark:border-[#F5F5F5]/25 animate-funai-voice" />
            )}
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-[#E5E5E5] bg-[#171717] text-[#FFFFFF] dark:border-[#404040] dark:bg-[#F5F5F5] dark:text-[#171717]">
              {isAiSpeaking ? (
                <Volume2 className="h-7 w-7" />
              ) : muted ? (
                <MicOff className="h-7 w-7" />
              ) : (
                <Mic className="h-7 w-7" />
              )}
            </div>
          </div>

          <div className="mt-4 text-sm font-medium text-[#171717] dark:text-[#F5F5F5]">
            {statusLabel}
          </div>

          {errorMessage && (
            <div className="mt-3 w-full rounded-md border border-[#E5E5E5] bg-[#F5F5F5] px-3 py-2 text-center text-xs text-[#525252] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-[#D4D4D4]">
              {errorMessage}
            </div>
          )}

          {/* Controls */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {!isActive ? (
              <button
                type="button"
                onClick={startVoiceSession}
                className="inline-flex items-center gap-2 rounded-md bg-[#171717] px-4 py-2 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5] whitespace-nowrap"
              >
                <Mic className="h-3.5 w-3.5" />
                Start Voice
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  disabled={status === 'mic_denied'}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#171717] transition-colors hover:bg-[#F5F5F5] disabled:opacity-40 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:bg-[#1F1F1F] whitespace-nowrap"
                >
                  {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  {muted ? 'Unmute' : 'Mute'}
                </button>

                <button
                  type="button"
                  onClick={stopPlaybackQueue}
                  disabled={!isAiSpeaking}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#171717] transition-colors hover:bg-[#F5F5F5] disabled:opacity-40 dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5] dark:hover:bg-[#1F1F1F] whitespace-nowrap"
                >
                  <Square className="h-3 w-3" />
                  Interrupt
                </button>

                <button
                  type="button"
                  onClick={cleanupSession}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#171717] px-3.5 py-2 text-xs font-medium text-[#FFFFFF] transition-colors hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717] dark:hover:bg-[#E5E5E5] whitespace-nowrap"
                >
                  <PhoneOff className="h-3.5 w-3.5" />
                  End
                </button>
              </>
            )}
          </div>
        </div>

        {/* Fallback text input when mic is denied */}
        {status === 'mic_denied' && (
          <div className="flex gap-2 border-t border-[#E5E5E5] px-4 py-3 dark:border-[#262626]">
            <input
              type="text"
              value={fallbackInput}
              onChange={(e) => setFallbackInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendTextToLive()}
              placeholder="Type a message..."
              className="flex-1 rounded-md border border-[#E5E5E5] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#171717] focus:border-[#171717] focus:outline-none dark:border-[#262626] dark:bg-[#0A0A0A] dark:text-[#F5F5F5]"
            />
            <button
              type="button"
              onClick={handleSendTextToLive}
              className="rounded-md bg-[#171717] px-3 py-1.5 text-xs font-medium text-[#FFFFFF] hover:bg-[#262626] dark:bg-[#F5F5F5] dark:text-[#171717]"
            >
              Send
            </button>
          </div>
        )}

        {/* Live Transcript */}
        <div className="max-h-44 overflow-y-auto border-t border-[#E5E5E5] bg-[#FFFFFF] px-5 py-3.5 dark:border-[#262626] dark:bg-[#0A0A0A]">
          <div className="mb-1.5 text-[11px] font-medium text-[#404040] dark:text-[#A3A3A3]">Transcript</div>
          {transcripts.length === 0 ? (
            <p className="text-xs text-[#404040] dark:text-[#A3A3A3]">
              Speak naturally in English, Hindi, or Hinglish.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {transcripts.map((line) => (
                <div
                  key={line.id}
                  className={line.role === 'user' ? 'text-[#404040] dark:text-[#A3A3A3]' : 'text-[#000000] dark:text-[#F5F5F5]'}
                >
                  <span className="font-semibold">{line.role === 'user' ? 'You: ' : 'FUN AI: '}</span>
                  <span>{line.text}</span>
                </div>
              ))}
              <div ref={transcriptEndRef} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
