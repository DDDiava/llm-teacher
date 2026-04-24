"use client";

import { useMemo, useState } from "react";

import { Bot, Loader2, Mic, MicOff, Power, Radio, SendHorizonal, Square, Volume2 } from "lucide-react";

import { useAvatarVoiceController } from "@/hooks/useAvatarVoiceController";
import { cn } from "@/lib/utils";
import type { AvatarProviderKind, AvatarVoiceState } from "@/types/avatar";

interface AvatarFloatingDockProps {
  onCommitUserInput: (text: string) => void;
}

const VOICE_STATE_COPY: Record<AvatarVoiceState, { label: string; description: string }> = {
  idle: {
    label: "待机",
    description: "点击唤醒数字助教",
  },
  armed: {
    label: "已唤醒",
    description: "等待语音输入",
  },
  listening: {
    label: "聆听中",
    description: "正在汇总你的问题",
  },
  thinking: {
    label: "提交中",
    description: "已发送给课堂助教",
  },
  speaking: {
    label: "播报中",
    description: "数字人正在讲解",
  },
  interrupted: {
    label: "已打断",
    description: "重新进入聆听",
  },
  error: {
    label: "异常",
    description: "请检查麦克风权限",
  },
};

const PROVIDER_COPY: Record<AvatarProviderKind, string> = {
  "tencent-cloud-h5": "腾讯云 H5 SDK",
  "browser-speech-demo": "浏览器语音预览",
};

function getStateTone(voiceState: AvatarVoiceState) {
  if (voiceState === "error") {
    return "border-rose-200 bg-rose-50 text-rose-700";
  }

  if (voiceState === "idle") {
    return "border-slate-200 bg-white text-slate-700";
  }

  if (voiceState === "thinking" || voiceState === "speaking") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }

  return "border-sky-200 bg-sky-50 text-sky-800";
}

export function AvatarFloatingDock({ onCommitUserInput }: AvatarFloatingDockProps) {
  const [manualDraft, setManualDraft] = useState("");
  const tencentAvatarH5Url = process.env.NEXT_PUBLIC_TENCENT_AVATAR_H5_URL?.trim() ?? "";
  const {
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
  } = useAvatarVoiceController({ onCommitUserInput });

  const stateCopy = VOICE_STATE_COPY[voiceState];
  const isAwake = voiceState !== "idle";
  const hasTencentAvatarH5Url = tencentAvatarH5Url.length > 0;
  const manualPlaceholder = useMemo(
    () =>
      browserSpeechSupported || providerKind === "tencent-cloud-h5"
        ? "也可以直接键入一句话"
        : "当前浏览器不支持语音识别，可先键入测试",
    [browserSpeechSupported, providerKind],
  );

  const handleManualSubmit = () => {
    const value = manualDraft.trim();
    if (!value) {
      return;
    }

    submitManualText(value);
    setManualDraft("");
  };

  if (!isAwake) {
    return (
      <button
        type="button"
        onClick={wake}
        className="fixed bottom-6 right-6 z-50 flex h-16 w-16 items-center justify-center rounded-full border border-sky-200 bg-sky-600 text-white shadow-[0_18px_45px_rgba(14,116,144,0.32)] transition hover:-translate-y-0.5 hover:bg-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-200"
        aria-label="唤醒数字助教"
      >
        <Bot className="size-7" />
      </button>
    );
  }

  return (
    <section className="fixed bottom-6 right-6 z-50 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-[0_22px_70px_rgba(15,23,42,0.24)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-600 text-white">
            <Bot className="size-6" />
            {voiceState === "listening" ? (
              <span className="absolute -right-1 -top-1 flex size-4">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-4 rounded-full bg-emerald-500" />
              </span>
            ) : null}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-950">数字助教</h2>
              <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", getStateTone(voiceState))}>
                {stateCopy.label}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">{stateCopy.description}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={sleep}
          className="rounded-full border border-slate-200 p-2 text-slate-500 transition hover:border-slate-300 hover:text-slate-800"
          aria-label="关闭数字助教"
        >
          <Power className="size-4" />
        </button>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
        {hasTencentAvatarH5Url ? (
          <iframe
            title="腾讯云智能数智人云渲染"
            src={tencentAvatarH5Url}
            allow="microphone; camera; autoplay; fullscreen"
            referrerPolicy="no-referrer"
            className="h-52 w-full border-0 bg-slate-950"
          />
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-2 bg-slate-950 px-4 text-center text-white">
            <Bot className="size-10" />
            <p className="text-sm font-medium">腾讯云 H5 画面待配置</p>
            <p className="text-xs leading-5 text-slate-200">
              配置 NEXT_PUBLIC_TENCENT_AVATAR_H5_URL 后，这里会显示云渲染数智人。
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Radio className="size-3.5" />
            {PROVIDER_COPY[providerKind]}
          </span>
          <span className="inline-flex items-center gap-1.5">
            {voiceState === "listening" ? <Mic className="size-3.5 text-emerald-600" /> : <MicOff className="size-3.5" />}
            {voiceState === "listening" ? "麦克风已开启" : "等待输入"}
          </span>
        </div>

        <div className="mt-3 min-h-[72px] rounded-lg bg-white p-3 text-sm leading-6 text-slate-700 ring-1 ring-slate-200">
          {pendingText ? (
            <p>{pendingText}</p>
          ) : lastCommittedText ? (
            <p className="text-slate-500">刚刚提交：{lastCommittedText}</p>
          ) : (
            <p className="text-slate-400">说出问题，停顿后会自动提交给课堂助教。</p>
          )}
        </div>

        {errorMessage ? <p className="mt-2 text-xs leading-5 text-rose-600">{errorMessage}</p> : null}
      </div>

      <div className="mt-3 flex gap-2">
        <input
          value={manualDraft}
          onChange={(event) => setManualDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleManualSubmit();
            }
          }}
          placeholder={manualPlaceholder}
          className="min-w-0 flex-1 rounded-full border border-slate-200 px-3 py-2 text-sm outline-none transition placeholder:text-slate-400 focus:border-sky-300 focus:ring-2 focus:ring-sky-100"
        />
        <button
          type="button"
          onClick={handleManualSubmit}
          disabled={!manualDraft.trim()}
          className="inline-flex size-10 items-center justify-center rounded-full bg-sky-600 text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:bg-slate-300"
          aria-label="提交文本给助教"
        >
          <SendHorizonal className="size-4" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={wake}
          className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-800 transition hover:border-sky-300"
        >
          {voiceState === "thinking" ? <Loader2 className="size-3.5 animate-spin" /> : <Mic className="size-3.5" />}
          持续聆听
        </button>
        <button
          type="button"
          onClick={commitPendingText}
          disabled={!pendingText}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-sky-200 hover:text-sky-800 disabled:cursor-not-allowed disabled:text-slate-400"
        >
          <SendHorizonal className="size-3.5" />
          立即提交
        </button>
        <button
          type="button"
          onClick={interrupt}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:border-rose-300"
        >
          <Square className="size-3.5" />
          打断
        </button>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-500">
          <Volume2 className="size-3.5" />
          播报待接入
        </span>
      </div>
    </section>
  );
}
