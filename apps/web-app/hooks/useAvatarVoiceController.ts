"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createTencentAvatarBridge, normalizeTranscript, type TencentAvatarBridge } from "@/lib/avatar/tencent-cloud-avatar";
import type { AvatarProviderKind, AvatarTranscriptSnapshot, AvatarVoiceState } from "@/types/avatar";

type BrowserSpeechRecognitionResult = {
  readonly isFinal: boolean;
  readonly 0: {
    readonly transcript: string;
  };
};

type BrowserSpeechRecognitionResultList = {
  readonly length: number;
  item: (index: number) => BrowserSpeechRecognitionResult;
  [index: number]: BrowserSpeechRecognitionResult;
};

type BrowserSpeechRecognitionEvent = {
  readonly results: BrowserSpeechRecognitionResultList;
};

type BrowserSpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

declare global {
  interface Window {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  }
}

interface UseAvatarVoiceControllerOptions {
  onCommitUserInput: (text: string) => void;
  silenceCommitMs?: number;
  minCommitChars?: number;
}

function getBrowserSpeechRecognitionConstructor() {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

function normalizeInputText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function isMeaningfulInput(value: string, minCommitChars: number) {
  const normalized = normalizeInputText(value);
  return normalized.length >= minCommitChars && !/^[嗯啊呃哦喂,.，。！？!?]+$/.test(normalized);
}

export function useAvatarVoiceController({
  onCommitUserInput,
  silenceCommitMs = 1200,
  minCommitChars = 2,
}: UseAvatarVoiceControllerOptions) {
  const [voiceState, setVoiceState] = useState<AvatarVoiceState>("idle");
  const [providerKind, setProviderKind] = useState<AvatarProviderKind>("browser-speech-demo");
  const [transcript, setTranscript] = useState<AvatarTranscriptSnapshot>({ finalText: "", interimText: "" });
  const [lastCommittedText, setLastCommittedText] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const tencentBridgeRef = useRef<TencentAvatarBridge | null>(null);
  const commitTimerRef = useRef<number | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const pendingTranscriptRef = useRef<AvatarTranscriptSnapshot>({ finalText: "", interimText: "" });

  const pendingText = useMemo(() => normalizeTranscript(transcript), [transcript]);
  const browserSpeechSupported = typeof window !== "undefined" && Boolean(getBrowserSpeechRecognitionConstructor());

  const clearCommitTimer = useCallback(() => {
    if (commitTimerRef.current) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  }, []);

  const clearTranscript = useCallback(() => {
    pendingTranscriptRef.current = { finalText: "", interimText: "" };
    setTranscript({ finalText: "", interimText: "" });
  }, []);

  const commitPendingText = useCallback(() => {
    clearCommitTimer();

    const nextText = normalizeTranscript(pendingTranscriptRef.current);
    if (!isMeaningfulInput(nextText, minCommitChars)) {
      clearTranscript();
      setVoiceState((current) => (current === "idle" ? "idle" : "armed"));
      return;
    }

    setLastCommittedText(nextText);
    setVoiceState("thinking");
    onCommitUserInput(nextText);
    clearTranscript();
    recognitionRef.current?.stop();

    window.setTimeout(() => {
      if (shouldKeepListeningRef.current) {
        setVoiceState("listening");
      }
    }, 250);
  }, [clearCommitTimer, clearTranscript, minCommitChars, onCommitUserInput]);

  const scheduleCommit = useCallback(() => {
    clearCommitTimer();
    commitTimerRef.current = window.setTimeout(commitPendingText, silenceCommitMs);
  }, [clearCommitTimer, commitPendingText, silenceCommitMs]);

  const applyTranscript = useCallback(
    (nextTranscript: AvatarTranscriptSnapshot) => {
      pendingTranscriptRef.current = nextTranscript;
      setTranscript(nextTranscript);
      setVoiceState("listening");
      scheduleCommit();
    },
    [scheduleCommit],
  );

  const stopBrowserRecognition = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) {
      return;
    }

    recognition.onend = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.stop();
    recognitionRef.current = null;
  }, []);

  const startBrowserRecognition = useCallback(() => {
    const Recognition = getBrowserSpeechRecognitionConstructor();
    if (!Recognition) {
      setVoiceState("armed");
      setErrorMessage("当前浏览器不支持内置语音识别。腾讯云 H5 SDK 接入后会使用其 ASR 能力。");
      return;
    }

    stopBrowserRecognition();

    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "zh-CN";
    recognition.onresult = (event) => {
      const nextTranscript: AvatarTranscriptSnapshot = { finalText: "", interimText: "" };

      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index] ?? event.results.item(index);
        const text = result[0]?.transcript ?? "";
        if (result.isFinal) {
          nextTranscript.finalText = `${nextTranscript.finalText} ${text}`.trim();
        } else {
          nextTranscript.interimText = `${nextTranscript.interimText} ${text}`.trim();
        }
      }

      applyTranscript(nextTranscript);
    };
    recognition.onerror = (event) => {
      setVoiceState("error");
      setErrorMessage(event.error ? `语音识别错误：${event.error}` : "语音识别暂时不可用。");
    };
    recognition.onend = () => {
      if (shouldKeepListeningRef.current) {
        try {
          recognition.start();
        } catch {
          setVoiceState("armed");
        }
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setVoiceState("listening");
      setErrorMessage(null);
    } catch {
      setVoiceState("error");
      setErrorMessage("语音识别启动失败，请检查麦克风权限。");
    }
  }, [applyTranscript, stopBrowserRecognition]);

  const startTencentAsr = useCallback(() => {
    const bridge = tencentBridgeRef.current;
    if (!bridge) {
      startBrowserRecognition();
      return;
    }

    bridge.startAsr();
    setProviderKind("tencent-cloud-h5");
    setVoiceState("listening");
    setErrorMessage(null);
  }, [startBrowserRecognition]);

  const wake = useCallback(() => {
    shouldKeepListeningRef.current = true;
    setVoiceState("armed");
    startTencentAsr();
  }, [startTencentAsr]);

  const sleep = useCallback(() => {
    shouldKeepListeningRef.current = false;
    clearCommitTimer();
    tencentBridgeRef.current?.stopAsr();
    stopBrowserRecognition();
    clearTranscript();
    setVoiceState("idle");
  }, [clearCommitTimer, clearTranscript, stopBrowserRecognition]);

  const interrupt = useCallback(() => {
    tencentBridgeRef.current?.stopSpeak();
    setVoiceState("interrupted");
    wake();
  }, [wake]);

  const submitManualText = useCallback(
    (value: string) => {
      const text = normalizeInputText(value);
      if (!isMeaningfulInput(text, minCommitChars)) {
        return;
      }

      pendingTranscriptRef.current = { finalText: text, interimText: "" };
      setTranscript({ finalText: text, interimText: "" });
      commitPendingText();
    },
    [commitPendingText, minCommitChars],
  );

  useEffect(() => {
    const bridge = createTencentAvatarBridge();
    tencentBridgeRef.current = bridge;

    if (!bridge) {
      setProviderKind("browser-speech-demo");
      return undefined;
    }

    setProviderKind("tencent-cloud-h5");
    return bridge.onAsrResult((result) => {
      if (result.sentenceComplete || result.isFinal) {
        pendingTranscriptRef.current = { finalText: result.text, interimText: "" };
        setTranscript({ finalText: result.text, interimText: "" });
        commitPendingText();
        return;
      }

      applyTranscript({ finalText: "", interimText: result.text });
    });
  }, [applyTranscript, commitPendingText]);

  useEffect(
    () => () => {
      clearCommitTimer();
      stopBrowserRecognition();
      tencentBridgeRef.current?.stopAsr();
    },
    [clearCommitTimer, stopBrowserRecognition],
  );

  return {
    voiceState,
    providerKind,
    pendingText,
    lastCommittedText,
    errorMessage,
    browserSpeechSupported,
    wake,
    sleep,
    interrupt,
    commitPendingText,
    submitManualText,
  };
}
