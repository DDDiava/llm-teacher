export type AvatarVoiceState =
  | "idle"
  | "armed"
  | "listening"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "error";

export type AvatarProviderKind = "tencent-cloud-h5" | "browser-speech-demo";

export interface AvatarVoiceInputRequest {
  id: string;
  text: string;
  source: "avatar-voice";
  createdAt: number;
}

export interface AvatarTranscriptSnapshot {
  finalText: string;
  interimText: string;
}
