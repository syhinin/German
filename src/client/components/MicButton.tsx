import { useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { AudioRecorder, transcribeBlob } from "../lib/audio";
import { hapticNotify, hapticTap } from "../lib/telegram";

interface MicButtonProps {
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
  className?: string;
}

export function MicButton({
  onTranscript,
  onError,
  disabled = false,
  label = "Говорити",
  compact = false,
  className = "",
}: MicButtonProps) {
  const [state, setState] = useState<"idle" | "recording" | "transcribing">("idle");
  const recorderRef = useRef<AudioRecorder | null>(null);

  const toggleRecording = async () => {
    if (disabled || state === "transcribing") return;

    if (state === "idle") {
      try {
        const rec = new AudioRecorder();
        await rec.start();
        recorderRef.current = rec;
        hapticTap("medium");
        setState("recording");
      } catch (err) {
        hapticNotify("error");
        onError?.(
          err instanceof Error
            ? err.message
            : "Немає доступу до мікрофона. Перевір дозволи браузера."
        );
      }
      return;
    }

    const rec = recorderRef.current;
    if (!rec) {
      setState("idle");
      return;
    }
    setState("transcribing");
    hapticTap("light");
    try {
      const { blob, durationMs } = await rec.stop();
      recorderRef.current = null;
      if (durationMs < 350 || blob.size < 400) {
        onError?.("Запис занадто короткий — спробуй говорити хоча б 1 секунду.");
        setState("idle");
        return;
      }
      const { text } = await transcribeBlob(blob);
      if (!text.trim()) {
        onError?.("Мовлення не розпізнано. Спробуй голосніше або введи текст.");
      } else {
        hapticNotify("success");
        onTranscript(text.trim());
      }
    } catch (err) {
      hapticNotify("error");
      onError?.(
        err instanceof Error ? err.message : "Помилка розпізнавання мовлення."
      );
    } finally {
      setState("idle");
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggleRecording}
        disabled={disabled || state === "transcribing"}
        aria-label={
          state === "recording"
            ? "Зупинити запис"
            : state === "transcribing"
            ? "Розпізнавання"
            : label
        }
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition ${
          state === "recording" ? "recording-pulse text-white" : "btn-secondary"
        }`}
        style={
          state === "recording"
            ? { backgroundColor: "var(--danger-solid)" }
            : undefined
        }
      >
        {state === "transcribing" ? (
          <Loader2 className="h-5 w-5 animate-spin" style={{ color: "var(--accent)" }} />
        ) : state === "recording" ? (
          <Square className="h-4 w-4 fill-current" />
        ) : (
          <Mic className="h-5 w-5" style={{ color: "var(--accent)" }} />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleRecording}
      disabled={disabled || state === "transcribing"}
      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
        state === "recording" ? "recording-pulse text-white" : "btn-primary"
      } ${className}`.trim()}
      style={
        state === "recording"
          ? { backgroundColor: "var(--danger-solid)" }
          : undefined
      }
    >
      {state === "transcribing" ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          Розпізнаю...
        </>
      ) : state === "recording" ? (
        <>
          <Square className="h-4 w-4 fill-current" />
          Зупинити
        </>
      ) : (
        <>
          <Mic className="h-4 w-4" />
          {label}
        </>
      )}
    </button>
  );
}
