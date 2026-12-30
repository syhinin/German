import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  Check,
  Copy,
  Download,
  FileText,
  Link2,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { hapticNotify } from "../lib/telegram";
import { CustomSelect } from "../components/CustomSelect";
import { SegmentedTabs } from "../components/SegmentedTabs";
import {
  DEFAULT_REMINDER_SETTINGS,
  PHASE_META,
  REMINDER_TIMEZONES,
  TTS_VOICES,
  type ContentPackSummary,
  type FamilyInvite,
  type FamilyPayload,
  type HealthPayload,
  type Phase,
  type ReminderSettings,
  type SessionMode,
  type TargetExam,
  type TtsVoice,
  type UserProfile,
} from "../../shared/types";

const REMINDER_WEEKDAYS = [
  { dow: 1, label: "Пн" },
  { dow: 2, label: "Вт" },
  { dow: 3, label: "Ср" },
  { dow: 4, label: "Чт" },
  { dow: 5, label: "Пт" },
  { dow: 6, label: "Сб" },
  { dow: 7, label: "Нд" },
] as const;

const REMINDER_TIME_OPTIONS = (() => {
  const opts: Array<{ value: string; label: string }> = [];
  for (let h = 5; h <= 23; h++) {
    for (const m of ["00", "30"]) {
      const value = `${String(h).padStart(2, "0")}:${m}`;
      opts.push({ value, label: value });
    }
  }
  return opts;
})();

const MONTHLY_DAYS_OPTIONS = [
  { value: "1", label: "За 1 день до кінця" },
  { value: "2", label: "За 2 дні до кінця" },
  { value: "3", label: "За 3 дні до кінця" },
  { value: "4", label: "За 4 дні до кінця" },
  { value: "5", label: "За 5 днів до кінця" },
];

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

  // Per-user customizable Telegram reminders (all enabled by default)
  const [reminders, setReminders] = useState<ReminderSettings>(
    () => profile.reminders ?? DEFAULT_REMINDER_SETTINGS
  );
  const [savingReminders, setSavingReminders] = useState(false);
  const [remindersSavedOk, setRemindersSavedOk] = useState(false);

  const toggleReminderDay = (dow: number) => {
    setReminders((prev) => {
      const exists = prev.days_of_week.includes(dow);
      const nextDays = exists
        ? prev.days_of_week.filter((d) => d !== dow)
        : [...prev.days_of_week, dow].sort((a, b) => a - b);
      return { ...prev, days_of_week: nextDays };
    });
  };

  const saveReminders = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReminders(true);
    setRemindersSavedOk(false);
    setError(null);
    try {
      const res = await apiFetch<{ profile: UserProfile }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ reminders }),
      });
      setReminders(res.profile.reminders);
      onProfileSaved(res.profile);
      setRemindersSavedOk(true);
      hapticNotify("success");
      setTimeout(() => setRemindersSavedOk(false), 2500);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося зберегти нагадування."
      );
    } finally {
      setSavingReminders(false);
    }
  };

  // Family & Telegram Invites (owner only)
  const [family, setFamily] = useState<FamilyPayload | null>(null);
  const [inviteLabel, setInviteLabel] = useState("");
  const [invitePhase, setInvitePhase] = useState<Phase>(0);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedInviteCode, setCopiedInviteCode] = useState<string | null>(null);
  const [familyMsg, setFamilyMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadFamily = useCallback(async () => {
    if (profile.role !== "owner") return;
    try {
      const data = await apiFetch<FamilyPayload>("/api/family");
      setFamily(data);
      setNowMs(Date.now());
    } catch {
      // ignore if unauthorized or offline
    }
  }, [profile.role]);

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
    void loadFamily();
    void fetch("/api/health")
      .then((r) => r.json())
      .then((d: HealthPayload) => setHealth(d))
      .catch(() => null);
  }, [loadPacks, loadFamily]);

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = inviteLabel.trim();
    if (!label || creatingInvite) return;
    setError(null);
    setFamilyMsg(null);
    setCreatingInvite(true);
    try {
      const res = await apiFetch<{ invite: FamilyInvite }>("/api/family/invites", {
        method: "POST",
        body: JSON.stringify({
          label,
          initialPhase: invitePhase,
          maxUses: 1,
          expiresDays: 7,
        }),
      });
      setInviteLabel("");
      hapticNotify("success");
      setFamilyMsg(
        res.invite.deep_link
          ? `Запрошення для «${res.invite.label}» створено! Скопіюй посилання та надішли в Telegram.`
          : `Код запрошення ${res.invite.code} створено.`
      );
      await loadFamily();
    } catch (err) {
      hapticNotify("error");
      setError(
        err instanceof Error ? err.message : "Не вдалося створити запрошення."
      );
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleCopyInvite = async (inv: FamilyInvite) => {
    const value = inv.deep_link ?? inv.code;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedInviteCode(inv.code);
      hapticNotify("success");
      setTimeout(() => setCopiedInviteCode(null), 2000);
    } catch {
      setError(`Скопіюй вручну: ${value}`);
    }
  };

  const handleDeleteInvite = async (code: string) => {
    setError(null);
    try {
      await apiFetch(`/api/family/invites/${encodeURIComponent(code)}`, {
        method: "DELETE",
      });
      hapticNotify("success");
      await loadFamily();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося видалити запрошення."
      );
    }
  };

  const handleRemoveMember = async (memberId: string, name: string) => {
    if (
      !window.confirm(
        `Видалити учасника «${name}» та всі його картки, сесії й записи?`
      )
    ) {
      return;
    }
    setError(null);
    try {
      await apiFetch(`/api/family/members/${encodeURIComponent(memberId)}`, {
        method: "DELETE",
      });
      hapticNotify("success");
      await loadFamily();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося видалити учасника."
      );
    }
  };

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
          interests: interests.length > 0 ? interests : ["Alltag in Deutschland"],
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

      {/* Active Account Identity Banner */}
      <section className="card-subtle flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
        <span className="text-secondary">
          Активний профіль:{" "}
          <strong style={{ color: "var(--text-primary)" }}>
            {profile.display_name}
          </strong>
        </span>
        <span
          className={
            profile.role === "owner"
              ? "badge-accent rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
              : "badge-success rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
          }
        >
          {profile.role === "owner" ? "Власник" : "Учасник"}
        </span>
      </section>

      {/* Family & Telegram Invites (Owner Only) */}
      {profile.role === "owner" && (
        <section className="card space-y-4 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-bold">
                <Users className="h-4 w-4" style={{ color: "var(--accent)" }} />
                Сім’я та запрошення (Telegram)
              </h2>
              <p className="text-secondary mt-0.5 text-xs">
                Створи одноразове посилання для братів. Кожен отримає власний
                приватний простір (FSRS, діалоги, Радар, аудіо).
              </p>
            </div>
            {family?.botUsername && (
              <span className="badge-accent shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                @{family.botUsername}
              </span>
            )}
          </div>

          <form
            onSubmit={handleCreateInvite}
            className="grid gap-2.5 sm:grid-cols-[1fr_170px_auto]"
          >
            <input
              type="text"
              value={inviteLabel}
              onChange={(e) => setInviteLabel(e.target.value)}
              placeholder="Ім’я (наприклад, Брат 1)"
              maxLength={50}
              className="input-field w-full px-3.5 py-2 text-sm"
            />
            <CustomSelect
              value={String(invitePhase)}
              options={phaseOptions}
              onChange={(val) => setInvitePhase(Number(val) as Phase)}
              ariaLabel="Стартова фаза для запрошеного"
            />
            <button
              type="submit"
              disabled={creatingInvite || !inviteLabel.trim()}
              className="btn-primary flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {creatingInvite ? "Створюю..." : "Запросити"}
            </button>
          </form>

          {familyMsg && (
            <div className="badge-success rounded-xl px-3 py-2 text-xs font-medium">
              {familyMsg}
            </div>
          )}

          {family && family.invites.length > 0 && (
            <div className="space-y-2">
              <div className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                Посилання-запрошення
              </div>
              {family.invites.map((inv) => {
                const isExpired = new Date(inv.expires_at).getTime() <= nowMs;
                const isUsed = inv.uses_count >= inv.max_uses;
                const phaseLabel =
                  inv.initial_phase === 0
                    ? "A2 → B1"
                    : inv.initial_phase === 1
                    ? "B1 → B2"
                    : "B2 → C1";
                const expDate = inv.expires_at.slice(0, 10);

                return (
                  <div
                    key={inv.code}
                    className="card-subtle flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold">{inv.label}</span>
                        <span className="badge-accent rounded-full px-2 py-0.5 text-[10px] font-semibold">
                          {phaseLabel}
                        </span>
                        <span
                          className={
                            isUsed
                              ? "badge-success rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              : isExpired
                              ? "badge-danger rounded-full px-2 py-0.5 text-[10px] font-semibold"
                              : "badge-warning rounded-full px-2 py-0.5 text-[10px] font-semibold"
                          }
                        >
                          {isUsed
                            ? `Активовано (${inv.uses_count}/${inv.max_uses})`
                            : isExpired
                            ? "Прострочено"
                            : `Очікує (${inv.uses_count}/${inv.max_uses})`}
                        </span>
                      </div>
                      <div className="text-muted flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-mono">{inv.code}</span>
                        <span>· діє до {expDate}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {!isUsed && !isExpired && (
                        <button
                          type="button"
                          onClick={() => void handleCopyInvite(inv)}
                          className="btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                        >
                          {copiedInviteCode === inv.code ? (
                            <>
                              <Check className="h-3.5 w-3.5" style={{ color: "var(--success-solid)" }} />
                              Скопійовано
                            </>
                          ) : (
                            <>
                              <Link2 className="h-3.5 w-3.5" />
                              Копіювати посилання
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteInvite(inv.code)}
                        className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg"
                        title="Видалити запрошення"
                        aria-label="Видалити запрошення"
                      >
                        <Trash2 className="h-3.5 w-3.5" style={{ color: "var(--danger-solid)" }} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {family && (
            <div className="space-y-2 pt-1">
              <div className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                Учасники ({family.members.length})
              </div>
              {family.members.map((m) => (
                <div
                  key={m.id}
                  className="card-subtle flex items-center justify-between gap-2 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: m.telegram_connected
                            ? "var(--success-solid)"
                            : "var(--warning-solid)",
                        }}
                        title={
                          m.telegram_connected
                            ? "Telegram підключено"
                            : "Telegram ще не підключено"
                        }
                      />
                      <span className="text-sm font-semibold">
                        {m.display_name}
                      </span>
                      <span
                        className={
                          m.role === "owner"
                            ? "badge-accent rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            : "badge-success rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        }
                      >
                        {m.role === "owner" ? "Власник" : "Учасник"}
                      </span>
                      <span className="text-muted text-[11px]">
                        {m.phase === 0
                          ? "A2→B1"
                          : m.phase === 1
                          ? "B1→B2"
                          : "B2→C1"}
                      </span>
                    </div>
                    <div className="text-secondary mt-0.5 text-[11px]">
                      Карток FSRS: {m.cards_count} · Сесій за 7 днів:{" "}
                      {m.sessions_7d}
                    </div>
                  </div>

                  {m.role !== "owner" && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveMember(m.id, m.display_name)}
                      className="btn-secondary flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                      title={`Видалити ${m.display_name}`}
                      aria-label={`Видалити ${m.display_name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" style={{ color: "var(--danger-solid)" }} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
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
              Голос озвучення (Німеччина)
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

      {/* Per-User Customizable Reminders */}
      <form onSubmit={saveReminders} className="card space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-base font-bold">
              {reminders.enabled ? (
                <Bell className="h-4 w-4" style={{ color: "var(--accent)" }} />
              ) : (
                <BellOff className="h-4 w-4" style={{ color: "var(--text-muted)" }} />
              )}
              Нагадування (Telegram)
            </h2>
            <p className="text-secondary mt-0.5 text-xs">
              Персональні налаштування лише для твого акаунту. Усі типи нагадувань
              необов’язкові — можеш увімкнути або вимкнути кожен окремо.
            </p>
          </div>
          <span
            className={`${
              reminders.enabled ? "badge-success" : "badge-neutral"
            } shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold`}
          >
            {reminders.enabled ? "Увімкнено" : "Вимкнено"}
          </span>
        </div>

        {!profile.telegram_chat_id && (
          <div className="badge-warning rounded-xl px-3 py-2 text-xs">
            Telegram ще не підключений — налаштування збережуться і почнуть діяти,
            щойно ти напишеш <code>/start</code> боту.
          </div>
        )}

        <label className="card-subtle flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-sm">
          <span className="font-semibold">Увімкнути нагадування</span>
          <input
            type="checkbox"
            checked={reminders.enabled}
            onChange={(e) =>
              setReminders((prev) => ({ ...prev, enabled: e.target.checked }))
            }
            className="h-4 w-4 rounded accent-blue-600"
          />
        </label>

        <div
          className={`space-y-3 ${reminders.enabled ? "" : "opacity-55"}`}
        >
          {/* Morning */}
          <div className="grid items-center gap-2.5 sm:grid-cols-[1fr_140px]">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs sm:text-sm">
              <input
                type="checkbox"
                disabled={!reminders.enabled}
                checked={reminders.morning_enabled}
                onChange={(e) =>
                  setReminders((prev) => ({
                    ...prev,
                    morning_enabled: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span className="font-medium">Ранкові (Картки вголос)</span>
            </label>
            <CustomSelect
              value={reminders.morning_time}
              options={REMINDER_TIME_OPTIONS}
              disabled={!reminders.enabled || !reminders.morning_enabled}
              ariaLabel="Час ранкового нагадування"
              onChange={(val) =>
                setReminders((prev) => ({ ...prev, morning_time: val }))
              }
            />
          </div>

          {/* Evening */}
          <div className="grid items-center gap-2.5 sm:grid-cols-[1fr_140px]">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs sm:text-sm">
              <input
                type="checkbox"
                disabled={!reminders.enabled}
                checked={reminders.evening_enabled}
                onChange={(e) =>
                  setReminders((prev) => ({
                    ...prev,
                    evening_enabled: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span className="font-medium">Вечірні (Діалог + Upgrade)</span>
            </label>
            <CustomSelect
              value={reminders.evening_time}
              options={REMINDER_TIME_OPTIONS}
              disabled={!reminders.enabled || !reminders.evening_enabled}
              ariaLabel="Час вечірнього нагадування"
              onChange={(val) =>
                setReminders((prev) => ({ ...prev, evening_time: val }))
              }
            />
          </div>

          {/* Monthly */}
          <div className="grid items-center gap-2.5 sm:grid-cols-[1fr_190px]">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs sm:text-sm">
              <input
                type="checkbox"
                disabled={!reminders.enabled}
                checked={reminders.monthly_enabled}
                onChange={(e) =>
                  setReminders((prev) => ({
                    ...prev,
                    monthly_enabled: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span className="font-medium">Місячний підсумок і чекпоінт</span>
            </label>
            <CustomSelect
              value={String(reminders.monthly_days_before_end)}
              options={MONTHLY_DAYS_OPTIONS}
              disabled={!reminders.enabled || !reminders.monthly_enabled}
              ariaLabel="Коли нагадувати про місячний підсумок"
              onChange={(val) =>
                setReminders((prev) => ({
                  ...prev,
                  monthly_days_before_end: Number(val),
                }))
              }
            />
          </div>

          {/* Owner TTS quota alerts */}
          {profile.role === "owner" && (
            <label className="flex cursor-pointer items-center gap-2.5 text-xs sm:text-sm">
              <input
                type="checkbox"
                disabled={!reminders.enabled}
                checked={reminders.tts_alerts_enabled}
                onChange={(e) =>
                  setReminders((prev) => ({
                    ...prev,
                    tts_alerts_enabled: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span className="font-medium">
                Алерти ліміту Google TTS (80% / 100%)
              </span>
            </label>
          )}

          {/* Days of week */}
          <div className="space-y-1.5 pt-1">
            <div className="text-secondary text-xs font-semibold">
              Дні тижня для щоденних нагадувань:
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {REMINDER_WEEKDAYS.map((day) => {
                const active = reminders.days_of_week.includes(day.dow);
                return (
                  <button
                    key={day.dow}
                    type="button"
                    disabled={!reminders.enabled}
                    aria-pressed={active}
                    onClick={() => toggleReminderDay(day.dow)}
                    className={`${
                      active ? "badge-accent" : "btn-secondary"
                    } rounded-xl py-2 text-xs font-semibold transition disabled:opacity-50`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Timezone */}
          <div>
            <label className="text-secondary mb-1.5 block text-xs font-semibold">
              Часовий пояс
            </label>
            <CustomSelect
              value={reminders.timezone}
              options={REMINDER_TIMEZONES.map((t) => ({
                value: t.value,
                label: t.label,
              }))}
              disabled={!reminders.enabled}
              ariaLabel="Часовий пояс нагадувань"
              onChange={(val) =>
                setReminders((prev) => ({ ...prev, timezone: val }))
              }
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={savingReminders}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            {savingReminders ? "Зберігаю..." : "Зберегти нагадування"}
          </button>
          {remindersSavedOk && (
            <span
              className="text-xs font-semibold"
              style={{ color: "var(--success-text)" }}
            >
              Нагадування збережено ✓
            </span>
          )}
        </div>
      </form>

      {/* Infrastructure Status */}
      {health && (
        <section className="card space-y-4 p-4 sm:p-5">
          <h3 className="text-muted text-xs font-semibold uppercase tracking-wider">
            Статус бекенду (Cloudflare Free Tier)
          </h3>
          <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
            <StatusBadge label="D1 SQLite" ok={health.dbOk} />
            <StatusBadge label="Workers AI" ok={health.aiBound} />
            <StatusBadge
              label="Google Chirp 3 HD"
              ok={Boolean(health.googleTtsConfigured && !health.ttsUsage?.limitReached)}
              danger={Boolean(health.googleTtsConfigured && health.ttsUsage?.limitReached)}
              fallback={
                health.googleTtsConfigured && health.ttsUsage?.limitReached
                  ? "Ліміт вичерпано"
                  : health.azureTtsConfigured
                  ? "Azure TTS"
                  : "Browser TTS"
              }
            />
            <StatusBadge
              label="Telegram Bot"
              ok={health.telegramConfigured}
              fallback="Опціонально"
            />
          </div>

          {health.ttsUsage && (
            <div className="card-subtle space-y-2 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                  Безкоштовний ліміт озвучення ({health.ttsUsage.month})
                </span>
                <span
                  className="font-bold tabular-nums"
                  style={{
                    color: health.ttsUsage.limitReached
                      ? "var(--danger-text)"
                      : health.ttsUsage.pct >= 80
                      ? "var(--warning-text)"
                      : "var(--success-text)",
                  }}
                >
                  {health.ttsUsage.usedChars.toLocaleString("uk-UA")} /{" "}
                  {health.ttsUsage.limitChars.toLocaleString("uk-UA")} симв. (
                  {health.ttsUsage.pct}%)
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--bg-card)" }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, health.ttsUsage.pct)}%`,
                    backgroundColor: health.ttsUsage.limitReached
                      ? "var(--danger-solid)"
                      : health.ttsUsage.pct >= 80
                      ? "var(--warning-solid)"
                      : "var(--success-solid)",
                  }}
                />
              </div>
              <div className="text-muted flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span>
                  Спільний кеш D1: {health.ttsUsage.cachedItems} фраз (
                  {(health.ttsUsage.cacheBytes / 1024 / 1024).toFixed(2)} МБ)
                </span>
                <span>
                  {health.ttsUsage.limitReached
                    ? "До 1-го числа працює резервний Browser TTS (0 списань)."
                    : "На 900 000 симв. Google API автоматично зупиниться (буфер 10% до 1M)."}
                </span>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function StatusBadge({
  label,
  ok,
  danger = false,
  fallback = "Не підключено",
}: {
  label: string;
  ok: boolean;
  danger?: boolean;
  fallback?: string;
}) {
  const bg = danger
    ? "var(--danger-bg)"
    : ok
    ? "var(--success-bg)"
    : "var(--warning-bg)";
  const border = danger
    ? "var(--danger-border)"
    : ok
    ? "var(--success-border)"
    : "var(--warning-border)";
  const dot = danger
    ? "var(--danger-solid)"
    : ok
    ? "var(--success-solid)"
    : "var(--warning-solid)";
  const text = danger
    ? "var(--danger-text)"
    : ok
    ? "var(--success-text)"
    : "var(--warning-text)";

  return (
    <div
      className="rounded-xl p-3"
      style={{
        backgroundColor: bg,
        border: `1px solid ${border}`,
      }}
    >
      <div className="flex items-center gap-1.5">
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: dot }}
        />
        <span
          className="text-[11px] font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          {label}
        </span>
      </div>
      <div className="mt-1 text-xs font-bold" style={{ color: text }}>
        {ok ? "Активно" : fallback}
      </div>
    </div>
  );
}
