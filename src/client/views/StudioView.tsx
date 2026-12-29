import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Settings,
  Sparkles,
  Upload,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { hapticNotify } from "../lib/telegram";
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

  // Settings local draft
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

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Gemini Pro Content Bridge */}
      <section className="card space-y-3 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-base font-bold">
              <Sparkles className="h-4 w-4 text-sky-400" />
              Gemini Pro Content Bridge
            </h2>
            <p className="text-muted mt-0.5 text-xs">
              Скопіюй промпт → встав у свою підписку Gemini Pro → поверни JSON
              сюди (0 API-токенів).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-900/70 p-1">
          <button
            type="button"
            onClick={() => setPromptKind("weekly_pack")}
            className={`rounded-lg py-2 text-xs font-semibold ${
              promptKind === "weekly_pack"
                ? "bg-sky-500/20 text-sky-300"
                : "text-slate-400"
            }`}
          >
            <Download className="mr-1 inline h-3 w-3" />
            Тижневий пакет (JSON)
          </button>
          <button
            type="button"
            onClick={() => setPromptKind("weekly_review")}
            className={`rounded-lg py-2 text-xs font-semibold ${
              promptKind === "weekly_review"
                ? "bg-sky-500/20 text-sky-300"
                : "text-slate-400"
            }`}
          >
            Глибокий розбір тижня
          </button>
        </div>

        <div className="relative">
          <textarea
            readOnly
            rows={7}
            value={promptText}
            className="w-full rounded-xl border border-slate-700/70 bg-slate-950/70 p-3 font-mono text-[11px] leading-relaxed text-slate-300 outline-none"
          />
          <button
            type="button"
            onClick={() => void copyPrompt()}
            className="btn-primary absolute right-2.5 top-2.5 flex items-center gap-1 px-2.5 py-1.5 text-[11px]"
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

        {promptKind === "weekly_pack" && (
          <div className="space-y-2 border-t border-slate-700/40 pt-3">
            <label className="flex items-center gap-1.5 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5 text-emerald-400" />
              Встав JSON-відповідь від Gemini Pro:
            </label>
            <textarea
              rows={5}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder='{ "title": "...", "phase": 0, "scenarios": [...], "cards": [...] }'
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 p-3 font-mono text-[11px] outline-none focus:border-sky-400"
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
              <div className="rounded-xl bg-emerald-500/15 px-3 py-2 text-xs text-emerald-300">
                {importMsg}
              </div>
            )}
          </div>
        )}

        {packs.length > 0 && (
          <div className="space-y-1.5 border-t border-slate-700/40 pt-3">
            <div className="text-muted text-[11px] font-semibold uppercase">
              Імпортовані пакети
            </div>
            {packs.map((pack) => (
              <div
                key={pack.id}
                className="flex items-center justify-between rounded-lg bg-slate-900/50 px-3 py-2 text-xs"
              >
                <span className="font-medium">{pack.title}</span>
                <span className="text-muted">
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
          <Settings className="h-4 w-4 text-sky-400" />
          Налаштування маршруту
        </h2>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-muted mb-1 block text-xs">Поточна фаза</label>
            <select
              value={phase}
              onChange={(e) => setPhase(Number(e.target.value) as Phase)}
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
            >
              <option value={0}>{PHASE_META[0].badge} — {PHASE_META[0].title}</option>
              <option value={1}>{PHASE_META[1].badge} — {PHASE_META[1].title}</option>
              <option value={2}>{PHASE_META[2].badge} — {PHASE_META[2].title}</option>
            </select>
          </div>

          <div>
            <label className="text-muted mb-1 block text-xs">Режим 30 хв</label>
            <select
              value={sessionMode}
              onChange={(e) => setSessionMode(e.target.value as SessionMode)}
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
            >
              <option value="20+10">20 + 10 хв («Сендвіч сну»)</option>
              <option value="15+15">15 + 15 хв (збалансований)</option>
              <option value="30">30 хв (суцільна сесія)</option>
            </select>
          </div>

          <div>
            <label className="text-muted mb-1 block text-xs">Цільовий іспит</label>
            <select
              value={targetExam}
              onChange={(e) => setTargetExam(e.target.value as TargetExam)}
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
            >
              <option value="universal">Універсально (Goethe або telc)</option>
              <option value="goethe">Goethe-Zertifikat C1</option>
              <option value="telc">telc Deutsch C1</option>
            </select>
          </div>

          <div>
            <label className="text-muted mb-1 block text-xs">
              Голос D-A-CH (TTS)
            </label>
            <select
              value={ttsVoice}
              onChange={(e) => setTtsVoice(e.target.value as TtsVoice)}
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
            >
              {TTS_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.region})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-muted mb-1 flex justify-between text-xs">
              <span>Швидкість мовлення TTS</span>
              <span className="font-semibold text-sky-300">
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
              className="w-full accent-sky-400"
            />
          </div>

          <div>
            <label className="text-muted mb-1 flex justify-between text-xs">
              <span>Тижнева ціль (сесій)</span>
              <span className="font-semibold text-emerald-300">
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
              className="w-full accent-emerald-400"
            />
          </div>
        </div>

        <div>
          <label className="text-muted mb-1 block text-xs">
            Твої домени інтересів (через кому)
          </label>
          <input
            value={interestsRaw}
            onChange={(e) => setInterestsRaw(e.target.value)}
            className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
          />
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showHints}
            onChange={(e) => setShowHints(e.target.checked)}
            className="h-4 w-4 accent-sky-400"
          />
          <span>Показувати підказки Redemittel у діалозі (рекомендовано для A2/B1)</span>
        </label>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={savingSettings}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            {savingSettings ? "Зберігаю..." : "Зберегти налаштування"}
          </button>
          {savedOk && (
            <span className="text-xs font-medium text-emerald-400">
              Збережено ✓
            </span>
          )}
        </div>
      </form>

      {/* Infrastructure Status */}
      {health && (
        <section className="card p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Статус бекенду (Cloudflare Free Tier)
          </h3>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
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
  fallback = "Немає",
}: {
  label: string;
  ok: boolean;
  fallback?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-700/40 bg-slate-900/50 px-3 py-2">
      <div className="text-muted text-[11px]">{label}</div>
      <div
        className={`mt-0.5 font-semibold ${
          ok ? "text-emerald-400" : "text-amber-300"
        }`}
      >
        {ok ? "Активно" : fallback}
      </div>
    </div>
  );
}
