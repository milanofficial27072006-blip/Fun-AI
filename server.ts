import 'dotenv/config';
import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { Modality, type LiveServerMessage } from '@google/genai';
import {
  buildSystemInstruction,
  liveAi,
} from './server/gemini';
import {
  AuthVerificationError,
  createApiApp,
  enforcementState,
  formatGeminiError,
  getUsageKey,
  logEvent,
  resolveUserAccess,
  verifyBearerToken,
  VoiceNameSchema,
  type AuthenticatedUser,
} from './server/app';
import { LIVE_VOICE_MODEL } from './src/shared/config';

async function startServer() {
  const app = createApiApp();

  // HTTP server & independent WebSocket bridge for Gemini Live API voice
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/ws/live', 'http://localhost');
    const token = reqUrl.searchParams.get('token') || '';
    const requestedVoice = reqUrl.searchParams.get('voice') || 'Zephyr';
    const personality = (reqUrl.searchParams.get('personality') || 'balanced') as
      | 'friendly'
      | 'savage'
      | 'serious'
      | 'balanced';
    const language = (reqUrl.searchParams.get('language') || 'auto') as
      | 'auto'
      | 'en'
      | 'hi'
      | 'hinglish';

    let wsUser: AuthenticatedUser | null = null;
    if (token) {
      try {
        wsUser = await verifyBearerToken(`Bearer ${token}`, 'ws_live');
      } catch (err) {
        logEvent('warn', 'ws_auth_failed', {
          code: err instanceof AuthVerificationError ? err.code : 'unknown',
          error: err instanceof Error ? err.message : String(err),
        });
        clientWs.send(
          JSON.stringify({
            type: 'error',
            message:
              err instanceof Error
                ? err.message
                : 'Invalid or expired session token. Please sign in again.',
          })
        );
        clientWs.close(1008, 'Unauthorized');
        return;
      }
    }

    const wsAccess = resolveUserAccess(wsUser, getUsageKey(wsUser, req.socket.remoteAddress));
    if (wsAccess.banned || wsAccess.blocked) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: wsAccess.banReason || 'Your account has been suspended by an administrator.',
        })
      );
      clientWs.close(1008, 'Account suspended');
      return;
    }
    if (enforcementState.maintenanceMode && !wsAccess.isAdmin) {
      clientWs.send(JSON.stringify({ type: 'error', message: enforcementState.maintenanceMessage }));
      clientWs.close(1013, 'Maintenance mode');
      return;
    }
    if (!wsAccess.unlimitedTokens) {
      if (!enforcementState.features.voiceChat || wsAccess.restrictions.includes('disable_voice')) {
        clientWs.send(
          JSON.stringify({ type: 'error', message: 'Voice chat is currently restricted.' })
        );
        clientWs.close(1008, 'Voice disabled');
        return;
      }
    }

    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings → Secrets.',
        })
      );
      clientWs.close(1011, 'Missing API key');
      return;
    }

    const safeVoice = VoiceNameSchema.safeParse(requestedVoice).success
      ? requestedVoice
      : 'Zephyr';
    const safePersonality = ['friendly', 'savage', 'serious', 'balanced'].includes(personality)
      ? personality
      : 'balanced';
    const safeLanguage = ['auto', 'en', 'hi', 'hinglish'].includes(language) ? language : 'auto';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (!isClosed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      sendSafe({ type: 'status', status: 'connecting' });

      session = await liveAi.live.connect({
        model: LIVE_VOICE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: buildSystemInstruction({
            personality: safePersonality,
            language: safeLanguage,
            mode: 'chat',
            isVoice: true,
          }),
        },
        callbacks: {
          onopen: () => {
            sendSafe({ type: 'status', status: 'connected', voice: safeVoice });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendSafe({ type: 'inputTranscript', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendSafe({ type: 'outputTranscript', text: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendSafe({ type: 'audio', data: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendSafe({ type: 'interrupted' });
            }
            if (content?.turnComplete) {
              sendSafe({ type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            const msg = err instanceof Error ? err.message : 'Live voice session error.';
            sendSafe({ type: 'error', message: msg });
          },
          onclose: () => {
            sendSafe({ type: 'status', status: 'closed' });
          },
        },
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      sendSafe({ type: 'error', message: formatted.message });
      clientWs.close(1011, 'Live connection failed');
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || isClosed) return;
      try {
        const data = JSON.parse(raw.toString()) as { type?: string; audio?: string; text?: string };
        if (data.type === 'audio' && typeof data.audio === 'string') {
          session.sendRealtimeInput({
            audio: { data: data.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (data.type === 'text' && typeof data.text === 'string' && data.text.trim()) {
          session.sendRealtimeInput({ text: data.text.slice(0, 1000) });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Already closed
      }
    });

    clientWs.on('error', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Already closed
      }
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`FUN AI server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FUN AI server:', err);
  process.exit(1);
});
