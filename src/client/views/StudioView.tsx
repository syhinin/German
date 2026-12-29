import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileText,
  Settings,
  Sparkles,
  Upload,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { hapticNotify } from "../lib/telegram";
import { CustomSelect } from "../components/CustomSelect";
import { SegmentedTabs } from "../components/SegmentedTabs";
import {
  PHASE_META,
  TTS_VOICES,
  type ContentPackSummary,
  type HealthPayload,
  type Phase,
  type SessionMode,
  type TargetExam,
  type TtsVoice,
  type UserProfile,
} from "../../shared/types";

interface StudioViewProps {
  profile: UserProfile;
  onProfileSaved: (profile: UserProfile) => void;
}

export function StudioView({ profile, onProfileSaved }: StudioViewProps) {
  const [promptKind, setPromptKind] = useState<"weekly_pack" | "weekly_review">(
    "weekly_pack"
  );
  const [promptText, setPromptText] = useState("");
  const [copied, setCopied] = useState(false);
  const [importJson, setImportJson] = useState("");
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [packs, setPacks] = useState<ContentPackSummary[]>([]);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [phase, setPhase] = useState<Phase>(profile.phase);
  const [sessionMode, setSessionMode] = useState<SessionMode>(profile.session_mode);
  const [targetExam, setTargetExam] = useState<TargetExam>(profile.target_exam);
  const [speechRate, setSpeechRate] = useState<number>(profile.speech_rate);
  const [showHints, setShowHints] = useState<boolean>(profile.show_hints);
  const [weeklyGoal, setWeeklyGoal] = useState<number>(profile.weekly_goal);
  const [ttsVoice, setTtsVoice] = useState<TtsVoice>(profile.tts_voice);
  const [interestsRaw, setInterestsRaw] = useState<string>(
    profile.interests.join(", ")
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  const loadPrompt = useCallback(async (kind: "weekly_pack" | "weekly_review") => {
    setError(null);
    try {
      const res = await apiFetch<{ prompt: string }>(
        `/api/bridge/prompt?type=${kind}`
      );
      setPromptText(res.prompt);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося згенерувати промпт."
      );
    }
  }, []);

  const loadPacks = useCallback(async () => {
    try {
      const res = await apiFetch<{ packs: ContentPackSummary[] }>(
        "/api/bridge/packs"
      );
      setPacks(res.packs);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadPrompt(promptKind);
  }, [promptKind, loadPrompt]);

  useEffect(() => {
    void loadPacks();
    void fetch("/api/health")
      .then((r) => r.json())
      .then((d: HealthPayload) => setHealth(d))
      .catch(() => null);
  }, [loadPacks]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      hapticNotify("success");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Не вдалося скопіювати автоматично — виділи текст вручну.");
    }
  };

  const handleImport = async () => {
    if (!importJson.trim() || importing) return;
    setError(null);
    setImportMsg(null);
    setImporting(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        pack: {
          title: string;
          scenarios_count: number;
          cards_count: number;
          skipped_duplicate_cards: number;
        };
      }>("/api/bridge/import", {
        method: "POST",
        body: JSON.stringify({ rawJson: importJson }),
      });
      hapticNotify("success");
      setImportMsg(
        `Імпортовано «${res.pack.title}»: сценаріїв ${res.pack.scenarios_count}, нових карток FSRS ${res.pack.cards_count}` +
          (res.pack.skipped_duplicate_cards > 0
            ? ` (пропущено дублікатів: ${res.pack.skipped_duplicate_cards})`
            : "")
      );
      setImportJson("");
      void loadPacks();
    } catch (err) {
      hapticNotify("error");
      setError(err instanceof Error ? err.message : "Помилка імпорту.");
    } finally {
      setImporting(false);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSavedOk(false);
    setError(null);
    try {
      const interests = interestsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiFetch<{ profile: UserProfile }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          phase,
          session_mode: sessionMode,
          target_exam: targetExam,
          speech_rate: speechRate,
          show_hints: showHints,
          weekly_goal: weeklyGoal,
          tts_voice: ttsVoice,
          interests: interests.length > 0 ? interests : ["Alltag in DACH"],
        }),
      });
      onProfileSaved(res.profile);
      setSavedOk(true);
      hapticNotify("success");
      setTimeout(() => setSavedOk(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося зберегти.");
    } finally {
      setSavingSettings(false);
    }
  };

  const phaseOptions = ([0, 1, 2] as const).map((p) => ({
    value: String(p),
    label: PHASE_META[p].badge,
    sublabel: PHASE_META[p].title,
  }));

  const modeOptions: { value: SessionMode; label: string; sublabel: string }[] = [
    { value: "20+10", label: "20 + 10 хв", sublabel: "«Сендвіч сну» (рекомендовано)" },
    { value: "15+15", label: "15 + 15 хв", sublabel: "Збалансований спліт" },
    { value: "30", label: "30 хв", sublabel: "Суцільна сесія" },
  ];

  const examOptions: { value: TargetExam; label: string }[] = [
    { value: "universal", label: "Універсально (Goethe або telc)" },
    { value: "goethe", label: "Goethe-Zertifikat C1" },
    { value: "telc", label: "telc Deutsch C1" },
  ];

  const voiceOptions = TTS_VOICES.map((v) => ({
    value: v.id,
    label: v.label,
    sublabel: v.region,
  }));

  return (
    <div className="space-y-4">
      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Gemini Pro Content Bridge */}
      <section className="card space-y-3.5 p-4 sm:p-5">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-bold">
            <Sparkles className="h-4 w-4" style={{ color: "var(--accent)" }} />
            Gemini Pro Content Bridge
          </h2>
          <p className="text-secondary mt-0.5 text-xs">
            Скопіюй промпт → встав у свою підписку Gemini Pro → поверни JSON сюди
            (0 API-токенів).
          </p>
        </div>

        <SegmentedTabs
          value={promptKind}
          onChange={setPromptKind}
          options={[
            {
              value: "weekly_pack",
              label: "Тижневий пакет (JSON)",
              icon: <Download className="h-3.5 w-3.5" />,
            },
            {
              value: "weekly_review",
              label: "Глибокий розбір тижня",
              icon: <FileText className="h-3.5 w-3.5" />,
            },
          ]}
        />

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-secondary text-xs font-semibold">
              Готовий промпт для Gemini Pro
            </span>
            <button
              type="button"
              onClick={() => void copyPrompt()}
              className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Скопійовано
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Копіювати
                </>
              )}
            </button>
          </div>
          <textarea
            readOnly
            rows={7}
            value={promptText}
            className="code-box w-full p-3 font-mono text-[11px] leading-relaxed"
          />
        </div>

        {promptKind === "weekly_pack" && (
          <div
            className="space-y-2.5 pt-3.5"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <label className="flex items-center gap-1.5 text-xs font-bold">
              <Upload className="h-3.5 w-3.5" style={{ color: "var(--success-solid)" }} />
              Встав JSON-відповідь від Gemini Pro:
            </label>
            <textarea
              rows={5}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder='{ "title": "...", "phase": 0, "scenarios": [...], "cards": [...] }'
              className="input-field w-full p-3 font-mono text-[11px]"
            />
            <button
              type="button"
              disabled={importing || !importJson.trim()}
              onClick={() => void handleImport()}
              className="btn-primary px-4 py-2 text-xs"
            >
              {importing ? "Імпортую..." : "Перевірити та імпортувати в D1"}
            </button>
            {importMsg && (
              <div className="badge-success rounded-xl px-3 py-2 text-xs font-medium">
                {importMsg}
              </div>
            )}
          </div>
        )}

        {packs.length > 0 && (
          <div
            className="space-y-1.5 pt-3.5"
            style={{ borderTop: "1px solid var(--border-subtle)" }}
          >
            <div className="text-muted text-[11px] font-semibold uppercase">
              Імпортовані пакети
            </div>
            {packs.map((pack) => (
              <div
                key={pack.id}
                className="card-subtle flex items-center justify-between px-3 py-2 text-xs"
              >
                <span className="font-semibold">{pack.title}</span>
                <span className="text-secondary">
                  {pack.scenarios_count} сцен. · {pack.cards_count} карт.
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Profile Settings */}
      <form onSubmit={saveSettings} className="card space-y-4 p-4 sm:p-5">
        <h2 className="flex items-center gap-1.5 text-base font-bold">
          <Settings className="h-4 w-4" style={{ color: "var(--accent)" }} />
          Налаштування маршруту
        </h2>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label className="text-secondary mb-1.5 block text-xs font-semibold">
              Поточна фаза
            </label>
            <CustomSelect
              value={String(phase)}
              options={phaseOptions}
              onChange={(val) => setPhase(Number(val) as Phase)}
              ariaLabel="Поточна фаза"
            />
          </div>

          <div>
            <label className="text-secondary mb-1.5 block text-xs font-semibold">
              Режим 30 хв
            </label>
            <CustomSelect
              value={sessionMode}
              options={modeOptions}
              onChange={(val) => setSessionMode(val)}
              ariaLabel="Режим 30 хв"
            />
          </div>

          <div>
            <label className="text-secondary mb-1.5 block text-xs font-semibold">
              Цільовий іспит
            </label>
            <CustomSelect
              value={targetExam}
              options={examOptions}
              onChange={(val) => setTargetExam(val)}
              ariaLabel="Цільовий іспит"
            />
          </div>

          <div>
            <label className="text-secondary mb-1.5 block text-xs font-semibold">
              Голос D-A-CH (TTS)
            </label>
            <CustomSelect
              value={ttsVoice}
              options={voiceOptions}
              onChange={(val) => setTtsVoice(val)}
              ariaLabel="Голос TTS"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-secondary mb-1.5 flex justify-between text-xs font-semibold">
              <span>Швидкість мовлення TTS</span>
              <span style={{ color: "var(--accent-text)" }}>
                {speechRate.toFixed(2)}x
              </span>
            </label>
            <input
              type="range"
              min={0.75}
              max={1.25}
              step={0.05}
              value={speechRate}
              onChange={(e) => setSpeechRate(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>

          <div>
            <label className="text-secondary mb-1.5 flex justify-between text-xs font-semibold">
              <span>Тижнева ціль (сесій)</span>
              <span style={{ color: "var(--success-text)" }}>
                {weeklyGoal} / 7
              </span>
            </label>
            <input
              type="range"
              min={3}
              max={7}
              step={1}
              value={weeklyGoal}
              onChange={(e) => setWeeklyGoal(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
          </div>
        </div>

        <div>
          <label className="text-secondary mb-1.5 block text-xs font-semibold">
            Твої домени інтересів (через кому)
          </label>
          <input
            value={interestsRaw}
            onChange={(e) => setInterestsRaw(e.target.value)}
            className="input-field w-full px-3.5 py-2.5 text-sm"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={showHints}
            onChange={(e) => setShowHints(e.target.checked)}
            className="h-4 w-4 rounded accent-blue-600"
          />
          <span className="text-secondary font-medium">
            Показувати підказки Redemittel у діалозі (рекомендовано для A2/B1)
          </span>
        </label>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={savingSettings}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            {savingSettings ? "Зберігаю..." : "Зберегти налаштування"}
          </button>
          {savedOk && (
            <span
              className="text-xs font-semibold"
              style={{ color: "var(--success-text)" }}
            >
              Збережено ✓
            </span>
          )}
        </div>
      </form>

      {/* Infrastructure Status */}
      {health && (
        <section className="card p-4 sm:p-5">
          <h3 className="text-muted mb-3 text-xs font-semibold uppercase tracking-wider">
            Статус бекенду (Cloudflare Free Tier)
          </h3>
          <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
            <StatusBadge label="D1 SQLite" ok={health.dbOk} />
            <StatusBadge label="Workers AI" ok={health.aiBound} />
            <StatusBadge
              label="Azure TTS"
              ok={health.azureTtsConfigured}
              fallback="Browser TTS"
            />
            <StatusBadge
              label="Telegram Bot"
              ok={health.telegramConfigured}
              fallback="Опціонально"
            />
          </div>
        </section>
      )}
    </div>
  );
}

function StatusBadge({
  label,
  ok,
  fallback = "Не підключено",
}: {
  label: string;
  ok: boolean;
  fallback?: string;
}) {
  return (
    <div
      className="rounded-xl p-3"
      style={{
        backgroundColor: ok ? "var(--success-bg)" : "var(--warning-bg)",
        border: `1px solid ${ok ? "var(--success-border)" : "var(--warning-border)"}`,
      }}
    >
      <div className="flex items-center gap-1.5">
        <span
          className="h-2 w-2 rounded-full"
          style={{
            backgroundColor: ok ? "var(--success-solid)" : "var(--warning-solid)",
          }}
        />
        <span
          className="text-[11px] font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          {label}
        </span>
      </div>
      <div
        className="mt-1 text-xs font-bold"
        style={{ color: ok ? "var(--success-text)" : "var(--warning-text)" }}
      >
        {ok ? "Активно" : fallback}
      </div>
    </div>
  );
}
