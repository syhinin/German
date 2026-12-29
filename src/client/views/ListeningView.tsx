import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Eye,
  Headphones,
  Loader2,
  Mic,
  Play,
  Radio,
  Send,
  Square,
  Volume2,
} from "lucide-react";
import { apiFetch, getAuthHeaders } from "../lib/api";
import { AudioRecorder, speakGerman, stopSpeaking } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { CustomSelect } from "../components/CustomSelect";
import { SegmentedTabs } from "../components/SegmentedTabs";
import type {
  DachAccent,
  DailyPodcast,
  ListeningClip,
  UserProfile,
} from "../../shared/types";

interface ListeningViewProps {
  profile: UserProfile;
}

const ACCENT_CHIPS: { value: "all" | DachAccent; label: string }[] = [
  { value: "all", label: "Усі D-A-CH" },
  { value: "de-DE", label: "DE" },
  { value: "de-AT", label: "AT" },
  { value: "de-CH", label: "CH" },
];

export function ListeningView({ profile }: ListeningViewProps) {
  const [subTab, setSubTab] = useState<"shadowing" | "podcast">("shadowing");
  const [accentFilter, setAccentFilter] = useState<"all" | DachAccent>("all");
  const [clips, setClips] = useState<ListeningClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Single-Pass state
  const [playedOnce, setPlayedOnce] = useState(false);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submittedScore, setSubmittedScore] = useState<number | null>(null);

  // Selective Shadowing state
  const [showReduced, setShowReduced] = useState(false);
  const [speed, setSpeed] = useState<number>(1.0);
  const [fastRunDone, setFastRunDone] = useState(false);
  const [shadowCount, setShadowCount] = useState(0);
  const [recordingMirror, setRecordingMirror] = useState(false);
  const [mirrorUrl, setMirrorUrl] = useState<string | null>(null);
  const mirrorRecorderRef = useRef<AudioRecorder | null>(null);

  // Podcast state
  const [podcasts, setPodcasts] = useState<DailyPodcast[]>([]);
  const [generatingPodcast, setGeneratingPodcast] = useState(false);
  const [sendingTgId, setSendingTgId] = useState<string | null>(null);
  const [podcastAudioUrls, setPodcastAudioUrls] = useState<Record<string, string>>({});

  const loadClips = useCallback(async () => {
    try {
      const q = accentFilter !== "all" ? `?accent=${accentFilter}` : "";
      const res = await apiFetch<{ clips: ListeningClip[] }>(
        `/api/listening/clips${q}`
      );
      setClips(res.clips);
      if (res.clips.length > 0 && !res.clips.some((c) => c.id === selectedClipId)) {
        const preferred =
          res.clips.find((c) => c.phase === profile.phase) ?? res.clips[0];
        setSelectedClipId(preferred.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження аудіо.");
    }
  }, [accentFilter, profile.phase, selectedClipId]);

  const loadPodcasts = useCallback(async () => {
    try {
      const res = await apiFetch<{ podcasts: DailyPodcast[] }>("/api/podcasts");
      setPodcasts(res.podcasts);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadClips();
  }, [loadClips]);

  useEffect(() => {
    if (subTab === "podcast") {
      void loadPodcasts();
    }
  }, [subTab, loadPodcasts]);

  useEffect(() => {
    return () => {
      if (mirrorUrl) URL.revokeObjectURL(mirrorUrl);
      stopSpeaking();
    };
  }, [mirrorUrl]);

  const activeClip = clips.find((c) => c.id === selectedClipId) ?? clips[0] ?? null;

  const resetClipState = () => {
    setPlayedOnce(false);
    setAnswers({});
    setSubmittedScore(null);
    setFastRunDone(false);
    setShadowCount(0);
    setShowReduced(false);
    if (mirrorUrl) {
      URL.revokeObjectURL(mirrorUrl);
      setMirrorUrl(null);
    }
    stopSpeaking();
  };

  const playClip = (rate: number, isSinglePass = false) => {
    if (!activeClip) return;
    if (isSinglePass) {
      setPlayedOnce(true);
    }
    void speakGerman(activeClip.transcript_clean, {
      voice: activeClip.voice_name,
      rate,
    });
    if (rate >= 1.25) {
      setFastRunDone(true);
    }
  };

  const submitQuestions = async () => {
    if (!activeClip || activeClip.questions.length === 0) return;
    let correct = 0;
    activeClip.questions.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) correct++;
    });
    const pct = Math.round((correct / activeClip.questions.length) * 100);
    setSubmittedScore(pct);
    hapticNotify(pct >= 60 ? "success" : "warning");
    try {
      await apiFetch(`/api/listening/clips/${activeClip.id}/complete`, {
        method: "POST",
        body: JSON.stringify({ singlePassScore: pct }),
      });
    } catch {
      // non-blocking
    }
  };

  const logShadowRun = async () => {
    if (!activeClip) return;
    const next = shadowCount + 1;
    setShadowCount(next);
    playClip(1.0);
    if (next === 3) {
      try {
        await apiFetch(`/api/listening/clips/${activeClip.id}/complete`, {
          method: "POST",
          body: JSON.stringify({ incrementShadowing: true }),
        });
      } catch {
        // non-blocking
      }
    }
  };

  const toggleMirrorRecord = async () => {
    if (!recordingMirror) {
      try {
        const rec = new AudioRecorder();
        await rec.start({ bitsPerSecond: 16000 });
        mirrorRecorderRef.current = rec;
        setRecordingMirror(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Немає доступу до мікрофона.");
      }
      return;
    }

    const rec = mirrorRecorderRef.current;
    if (!rec) return;
    const { blob } = await rec.stop();
    mirrorRecorderRef.current = null;
    setRecordingMirror(false);
    if (mirrorUrl) URL.revokeObjectURL(mirrorUrl);
    setMirrorUrl(URL.createObjectURL(blob));
  };

  const generatePodcast = async () => {
    setGeneratingPodcast(true);
    setError(null);
    try {
      const res = await apiFetch<{ podcast: DailyPodcast }>(
        "/api/podcasts/generate",
        {
          method: "POST",
          body: JSON.stringify({ sendToTelegram: false }),
        }
      );
      if (res.podcast) {
        setPodcasts((prev) => [res.podcast, ...prev]);
        hapticNotify("success");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося згенерувати подкаст."
      );
    } finally {
      setGeneratingPodcast(false);
    }
  };

  const sendPodcastTelegram = async (id: string) => {
    setSendingTgId(id);
    setError(null);
    try {
      await apiFetch(`/api/podcasts/${id}/send-telegram`, { method: "POST" });
      setPodcasts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, sent_to_telegram: true } : p))
      );
      hapticNotify("success");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Помилка надсилання в Telegram."
      );
    } finally {
      setSendingTgId(null);
    }
  };

  const loadPodcastAudio = async (audioId: string) => {
    if (podcastAudioUrls[audioId]) return;
    const res = await fetch(`/api/audio/${audioId}`, {
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      const blob = await res.blob();
      setPodcastAudioUrls((prev) => ({
        ...prev,
        [audioId]: URL.createObjectURL(blob),
      }));
    }
  };

  return (
    <div className="space-y-4">
      <SegmentedTabs
        value={subTab}
        onChange={setSubTab}
        options={[
          {
            value: "shadowing",
            label: "D-A-CH + Shadowing",
            icon: <Headphones className="h-3.5 w-3.5" />,
          },
          {
            value: "podcast",
            label: "Подкаст у дорогу (i+1)",
            icon: <Radio className="h-3.5 w-3.5" />,
          },
        ]}
      />

      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {subTab === "shadowing" && (
        <div className="space-y-4">
          {/* Accent Filter + Clip Picker */}
          <section className="card space-y-3 p-4">
            <div className="flex flex-wrap gap-1.5">
              {ACCENT_CHIPS.map((chip) => {
                const active = accentFilter === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => {
                      setAccentFilter(chip.value);
                      resetClipState();
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      active ? "badge-accent" : "badge-neutral"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {clips.length > 0 && (
              <CustomSelect
                value={activeClip?.id ?? ""}
                options={clips.map((c) => ({
                  value: c.id,
                  label: `[${c.accent}] ${c.title}`,
                  sublabel: `Фаза ${c.phase} · ${c.topic_tag}`,
                }))}
                onChange={(val) => {
                  setSelectedClipId(val);
                  resetClipState();
                }}
              />
            )}
          </section>

          {activeClip && (
            <>
              {/* Step 1: Single-Pass Mode */}
              <section className="card space-y-3.5 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">
                      1. Single-Pass Mode (без тексту)
                    </h2>
                    <p className="text-secondary text-xs">
                      Прослухай уривок 1 раз і дай відповідь на питання — як на іспиті.
                    </p>
                  </div>
                  <span className="badge-accent rounded-full px-2.5 py-0.5 text-xs font-semibold">
                    {activeClip.accent}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={playedOnce && submittedScore === null && profile.phase === 2}
                    onClick={() => playClip(1.0, true)}
                    className="btn-primary flex items-center gap-2 px-4 py-2.5 text-xs"
                  >
                    <Play className="h-4 w-4" />
                    {playedOnce ? "Відтворено (1×)" : "Прослухати 1 раз (1.0x)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => stopSpeaking()}
                    className="btn-secondary px-3 py-2 text-xs font-semibold"
                  >
                    Стоп
                  </button>
                </div>

                {activeClip.questions.length > 0 && (
                  <div className="space-y-3 pt-1">
                    {activeClip.questions.map((q, qIdx) => (
                      <div key={qIdx} className="card-subtle space-y-2 p-3.5">
                        <div className="text-sm font-semibold">
                          {qIdx + 1}. {q.questionUk}
                        </div>
                        <div className="space-y-1.5">
                          {q.options.map((opt, oIdx) => {
                            const selected = answers[qIdx] === oIdx;
                            const isCorrect = oIdx === q.correctIndex;
                            let cls = "btn-secondary";
                            if (submittedScore !== null) {
                              if (isCorrect) cls = "badge-success";
                              else if (selected) cls = "badge-danger";
                            } else if (selected) {
                              cls = "badge-accent";
                            }
                            return (
                              <button
                                key={oIdx}
                                type="button"
                                disabled={submittedScore !== null}
                                onClick={() =>
                                  setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))
                                }
                                className={`${cls} w-full rounded-xl px-3 py-2 text-left text-xs font-medium`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {submittedScore !== null && q.explanationUk && (
                          <div className="text-secondary text-[11px]">
                            {q.explanationUk}
                          </div>
                        )}
                      </div>
                    ))}

                    {submittedScore === null ? (
                      <button
                        type="button"
                        onClick={() => void submitQuestions()}
                        className="btn-primary px-4 py-2 text-xs"
                      >
                        Перевірити відповіді
                      </button>
                    ) : (
                      <div className="badge-success inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold">
                        <CheckCircle2 className="h-4 w-4" />
                        Результат Single-Pass: {submittedScore}%
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Step 2: Selective Shadowing (Hamada protocol) */}
              <section className="card space-y-3.5 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">
                      2. Selective Shadowing (протокол Hamada)
                    </h2>
                    <p className="text-secondary text-xs">
                      1× на 1.25x → 3–4× повтори на 1.0x вголос → порівняй свій запис.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowReduced((v) => !v)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      showReduced ? "badge-warning" : "badge-neutral"
                    }`}
                  >
                    <Eye className="mr-1 inline h-3 w-3" />
                    {showReduced ? "Живі редукції: УВІМК" : "Живі редукції"}
                  </button>
                </div>

                <div className="card-subtle p-3.5 text-sm leading-relaxed">
                  {showReduced
                    ? activeClip.transcript_reduced
                    : activeClip.transcript_clean}
                </div>

                {showReduced && activeClip.reductions.length > 0 && (
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {activeClip.reductions.map((r, idx) => (
                      <div key={idx} className="badge-warning rounded-lg px-2.5 py-2 text-xs">
                        <strong>{r.spoken}</strong> → {r.standard}
                        <div className="mt-0.5 opacity-80">{r.noteUk}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {[0.85, 1.0, 1.25, 1.4].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setSpeed(r);
                        playClip(r);
                      }}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        speed === r ? "badge-accent" : "btn-secondary"
                      }`}
                    >
                      <Volume2 className="mr-1 inline h-3 w-3" />
                      {r}x
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => void logShadowRun()}
                    className="btn-primary px-3.5 py-1.5 text-xs"
                  >
                    Shadowing 1.0x ({shadowCount}/4)
                  </button>
                  <span className="text-muted text-[11px]">
                    {fastRunDone ? "✓ 1.25x+ виконано" : "Спершу натисни 1.25x"}
                  </span>
                </div>

                {/* Local A/B Voice Mirror (0 server bytes!) */}
                <div
                  className="flex flex-wrap items-center gap-2 pt-3"
                  style={{ borderTop: "1px solid var(--border-subtle)" }}
                >
                  <button
                    type="button"
                    onClick={() => void toggleMirrorRecord()}
                    className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                      recordingMirror ? "recording-pulse text-white" : "btn-secondary"
                    }`}
                    style={
                      recordingMirror
                        ? { backgroundColor: "var(--danger-solid)" }
                        : undefined
                    }
                  >
                    {recordingMirror ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current" />
                        Зупинити
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                        Записати себе (A/B дзеркало)
                      </>
                    )}
                  </button>
                  {mirrorUrl && <audio controls src={mirrorUrl} className="h-9 flex-1" />}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {subTab === "podcast" && (
        <div className="space-y-4">
          <section className="card space-y-3 p-4 sm:p-5">
            <h2 className="text-base font-bold">Особистий «Подкаст у дорогу» (i+1)</h2>
            <p className="text-secondary text-xs leading-relaxed">
              Генерує короткий 2–3-хвилинний німецький аудіодайджест із твоїх
              активних FSRS-чанків та інтересів (ротація DE / AT / CH). Можна
              озвучити прямо тут або надіслати в Telegram.
            </p>
            <button
              type="button"
              disabled={generatingPodcast}
              onClick={() => void generatePodcast()}
              className="btn-primary flex items-center gap-2 px-4 py-2.5 text-xs"
            >
              {generatingPodcast ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Radio className="h-4 w-4" />
              )}
              {generatingPodcast
                ? "Генерую епізод..."
                : "Згенерувати новий подкаст (i+1)"}
            </button>
          </section>

          {podcasts.map((pod) => (
            <article key={pod.id} className="card space-y-3 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="badge-accent rounded-full px-2.5 py-0.5 text-[10px] font-semibold">
                    {pod.accent} · {pod.podcast_date}
                  </span>
                  <h3 className="mt-1.5 text-base font-bold">{pod.title}</h3>
                  <p className="text-secondary mt-1 text-xs">{pod.summary_uk}</p>
                </div>
                <button
                  type="button"
                  disabled={sendingTgId === pod.id}
                  onClick={() => void sendPodcastTelegram(pod.id)}
                  className="btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                >
                  <Send className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                  {pod.sent_to_telegram ? "Надіслано ✓" : "У Telegram"}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {pod.audio_id ? (
                  podcastAudioUrls[pod.audio_id] ? (
                    <audio
                      controls
                      src={podcastAudioUrls[pod.audio_id]}
                      className="h-9 w-full"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => void loadPodcastAudio(pod.audio_id!)}
                      className="btn-primary flex items-center gap-1.5 px-3.5 py-2 text-xs"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Слухати MP3
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      void speakGerman(pod.script_de, {
                        voice:
                          pod.accent === "de-AT"
                            ? "de-AT-IngridNeural"
                            : pod.accent === "de-CH"
                            ? "de-CH-LeniNeural"
                            : "de-DE-KatjaNeural",
                        rate: profile.speech_rate,
                      })
                    }
                    className="btn-primary flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Слухати (TTS)
                  </button>
                )}
              </div>

              {pod.featured_chunks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pod.featured_chunks.map((ch, idx) => (
                    <span
                      key={idx}
                      className="badge-neutral px-2.5 py-1 text-[11px] font-medium"
                    >
                      {ch.phraseDe} — {ch.translationUk}
                    </span>
                  ))}
                </div>
              )}

              <details className="text-xs">
                <summary className="text-secondary cursor-pointer font-semibold">
                  Показати повний текст епізоду
                </summary>
                <p className="card-subtle mt-2 whitespace-pre-line p-3 leading-relaxed">
                  {pod.script_de}
                </p>
              </details>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
