import type { AvatarTranscriptSnapshot } from "@/types/avatar";

export type TencentAvatarEventName =
  | "speak-start"
  | "speak-finish"
  | "speak-error"
  | "asr-result"
  | "ready";

export interface TencentAvatarAsrResult {
  text: string;
  sentenceComplete?: boolean;
  isFinal?: boolean;
}

export interface TencentAvatarBridge {
  startAsr: () => void;
  stopAsr: () => void;
  speak: (text: string) => void;
  streamSpeak: (chunks: string[]) => void;
  stopSpeak: () => void;
  onAsrResult: (handler: (result: TencentAvatarAsrResult) => void) => () => void;
}

type TencentPackage =
  | {
      asrControlCommand: {
        enableAsr: boolean;
      };
    }
  | {
      speakCommand: {
        actorName: string;
        text: string;
        isSmartAction: boolean;
      };
    }
  | {
      sessionId: string;
      traceId: string;
      streamSpeakCommand: {
        actorName: string;
        text: string;
        sequenceNumber: number;
        isFinal: boolean;
        isSmartAction: boolean;
      };
    }
  | {
      stopSpeakCommand: {
        actorName: string;
      };
    };

interface TencentWindowBridge {
  sendPackage: (payload: TencentPackage) => void;
  on: (eventName: "package", handler: (payload: unknown) => void) => void;
  removeListener: (eventName: "package", handler: (payload: unknown) => void) => void;
}

declare global {
  interface Window {
    TVH?: TencentWindowBridge;
  }
}

const ACTOR_NAME = "xiaowei";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readAsrPayload(payload: unknown): TencentAvatarAsrResult | null {
  if (!isRecord(payload) || !isRecord(payload.asrResultUpdateCommand)) {
    return null;
  }

  const command = payload.asrResultUpdateCommand;
  const text = typeof command.text === "string" ? command.text : "";
  const sentenceComplete = typeof command.sentenceComplete === "boolean" ? command.sentenceComplete : undefined;
  const isFinal = typeof command.isFinal === "boolean" ? command.isFinal : sentenceComplete;

  if (!text.trim()) {
    return null;
  }

  return { text, sentenceComplete, isFinal };
}

function createTraceId() {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 32);
}

export function normalizeTranscript({ finalText, interimText }: AvatarTranscriptSnapshot) {
  return [finalText, interimText]
    .map((item) => item.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

export function createTencentAvatarBridge(sessionId = "local-session"): TencentAvatarBridge | null {
  if (typeof window === "undefined" || !window.TVH) {
    return null;
  }

  const bridge = window.TVH;

  return {
    startAsr: () => {
      bridge.sendPackage({ asrControlCommand: { enableAsr: true } });
    },
    stopAsr: () => {
      bridge.sendPackage({ asrControlCommand: { enableAsr: false } });
    },
    speak: (text: string) => {
      bridge.sendPackage({
        speakCommand: {
          actorName: ACTOR_NAME,
          text,
          isSmartAction: true,
        },
      });
    },
    streamSpeak: (chunks: string[]) => {
      const traceId = createTraceId();

      chunks.forEach((chunk, index) => {
        bridge.sendPackage({
          sessionId,
          traceId,
          streamSpeakCommand: {
            actorName: ACTOR_NAME,
            text: chunk,
            sequenceNumber: index + 1,
            isFinal: index === chunks.length - 1,
            isSmartAction: true,
          },
        });
      });
    },
    stopSpeak: () => {
      bridge.sendPackage({ stopSpeakCommand: { actorName: ACTOR_NAME } });
    },
    onAsrResult: (handler) => {
      const listener = (payload: unknown) => {
        const result = readAsrPayload(payload);
        if (result) {
          handler(result);
        }
      };

      bridge.on("package", listener);
      return () => bridge.removeListener("package", listener);
    },
  };
}
