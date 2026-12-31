import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Headphones,
  Lightbulb,
  Moon,
  Radar,
  Repeat,
  Settings,
  Sparkles,
  Target,
  TrendingUp,
  Volume2,
  X,
  XCircle,
} from "lucide-react";
import {
  DAILY_BLOCK_GUIDES,
  estimateTimelineMonths,
  getAppSectionGuides,
} from "../lib/tutorial-data";
import { PHASE_META, type UserProfile } from "../../shared/types";

interface InteractiveTutorialProps {
  profile: UserProfile;
  onClose: () => void;
  onFinish: () => void;
}

const TOTAL_STEPS = 6;

const STEP_TITLES = [
  "Для чого цей застосунок",
  "Твій щоденний цикл",
  "Практика: Самовиправлення",
  "Практика: Upgrade + Картки",
  "Карта застосунку",
  "Який очікувати результат",
];

const REPAIR_OPTIONS = [
  {
    id: "wrong1",
    text: "Ich komme später, weil ich habe einen Termin.",
    correct: false,
    feedback:
      "Майже! Це найчастіша помилка рівня B1: після сполучника «weil» дієслово не залишається на 2-му місці.",
  },
  {
    id: "right",
    text: "Ich komme später, weil ich einen Termin habe.",
    correct: true,
    feedback:
      "Точно в ціль! У підрядному реченні (weil/dass/wenn/obwohl) дієслово завжди йде в самий кінець. У застосунку ти ще й промовляєш це вголос!",
  },
  {
    id: "wrong2",
    text: "Ich komme später, weil habe ich einen Termin.",
    correct: false,
    feedback:
      "Ні, інверсія «habe ich» буває після «deshalb» або «trotzdem», але не після «weil».",
  },
];

const FSRS_SIM_OPTIONS = [
  { rating: 1, label: "Знову", interval: "10 хв", note: "Побачиш ще раз сьогодні, поки не закріпиться.", cls: "badge-danger" },
  { rating: 2, label: "Важко", interval: "12 год", note: "Пригадаєш уже наступного ранку після сну.", cls: "badge-warning" },
  { rating: 3, label: "Добре", interval: "1 день", note: "Оптимальний крок інтервального повторення (ретенція 90%).", cls: "badge-success" },
  { rating: 4, label: "Легко", interval: "4 дні", note: "Не витрачаєш зайві хвилини на те, що вже знаєш.", cls: "badge-accent" },
] as const;

export function InteractiveTutorial({
  profile,
  onClose,
  onFinish,
}: InteractiveTutorialProps) {
  const [step, setStep] = useState(0);

  // Step 1 interactive toggle
  const [scheduleDemo, setScheduleDemo] = useState<"split" | "full">("split");

  // Step 2 interactive timeline
  const [selectedBlockId, setSelectedBlockId] = useState<string>("dialogue");

  // Step 3 interactive self-repair drill
  const [pickedRepairId, setPickedRepairId] = useState<string | null>(null);

  // Step 4 interactive Upgrade + FSRS simulation
  const [upgraded, setUpgraded] = useState(false);
  const [pickedFsrsRating, setPickedFsrsRating] = useState<number | null>(null);

  // Step 5 interactive app map
  const sectionGuides = getAppSectionGuides(profile.phase);
  const [selectedSectionId, setSelectedSectionId] = useState<string>("today");

  // Step 6 interactive timeline estimator
  const [daysPerWeek, setDaysPerWeek] = useState<number>(6);
  const [withRoadAudio, setWithRoadAudio] = useState<boolean>(true);

  const estimate = estimateTimelineMonths(
    daysPerWeek,
    withRoadAudio,
    profile.phase
  );

  const phaseInfo = PHASE_META[profile.phase];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const progressPct = Math.round(((step + 1) / TOTAL_STEPS) * 100);
  const activeBlock =
    DAILY_BLOCK_GUIDES.find((b) => b.id === selectedBlockId) ??
    DAILY_BLOCK_GUIDES[0];
  const activeRepairOption =
    REPAIR_OPTIONS.find((o) => o.id === pickedRepairId) ?? null;
  const activeFsrsOption =
    FSRS_SIM_OPTIONS.find((o) => o.rating === pickedFsrsRating) ?? null;
  const activeSection =
    sectionGuides.find((s) => s.id === selectedSectionId) ?? sectionGuides[0];

  const toneBadgeClass = (tone: "accent" | "warning" | "success" | "neutral") => {
    if (tone === "accent") return "badge-accent";
    if (tone === "warning") return "badge-warning";
    if (tone === "success") return "badge-success";
    return "badge-neutral";
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5"
      style={{ backgroundColor: "rgba(15, 23, 42, 0.72)", backdropFilter: "blur(6px)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Інтерактивний гайд DeutschSprint"
    >
      <div
        className="card flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden shadow-2xl"
        style={{ backgroundColor: "var(--bg-card)" }}
      >
        {/* Top Progress Header */}
        <div
          className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-6"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent-text)",
              }}
            >
              <BookOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold">
                {STEP_TITLES[step]}
              </div>
              <div className="text-muted text-[11px]">
                Крок {step + 1} з {TOTAL_STEPS} · {phaseInfo.badge}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn-secondary flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            aria-label="Закрити туторіал"
            title="Закрити"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Progress Bar */}
        <div
          className="h-1.5 w-full shrink-0"
          style={{ backgroundColor: "var(--bg-subtle)" }}
        >
          <div
            className="h-full transition-all duration-300"
            style={{
              width: `${progressPct}%`,
              backgroundColor: "var(--accent)",
            }}
          />
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {/* STEP 1: Why this app exists */}
          {step === 0 && (
            <div className="space-y-4">
              <div>
                <span className="badge-accent inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
                  <Target className="h-3.5 w-3.5" />
                  Безкоштовний AI-тренажер для 30 хв/день
                </span>
                <h2 className="mt-2.5 text-xl font-bold leading-snug">
                  Чому DeutschSprint працює швидше за звичайні курси?
                </h2>
                <p className="text-secondary mt-1.5 text-sm leading-relaxed">
                  Мета проста: <strong>максимум живого говоріння</strong> з
                  корекцією помилок щодня. Пасивне читання або зазубрювання
                  окремих слів не знімає мовний бар’єр і не виправляє типові
                  помилки.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="card-subtle space-y-1.5 p-3.5">
                  <div className="text-muted text-[11px] font-bold uppercase">
                    Звичайний груповий курс
                  </div>
                  <div className="text-xl font-extrabold">~23 год</div>
                  <p className="text-secondary text-xs leading-relaxed">
                    Мовлення за цілий рівень у групі на 16 осіб (часто ~70% часу
                    говорить викладач, а помилки в парах ніхто не виправляє).
                  </p>
                </div>

                <div
                  className="rounded-xl p-3.5"
                  style={{
                    backgroundColor: "var(--success-bg)",
                    border: "1px solid var(--success-border)",
                  }}
                >
                  <div
                    className="text-[11px] font-bold uppercase"
                    style={{ color: "var(--success-text)" }}
                  >
                    DeutschSprint (10 хв/день × 6 дн)
                  </div>
                  <div
                    className="text-xl font-extrabold"
                    style={{ color: "var(--success-text)" }}
                  >
                    52–62 год/рік
                  </div>
                  <p
                    className="mt-1 text-xs leading-relaxed"
                    style={{ color: "var(--text-primary)" }}
                  >
                    Чистої <strong>індивідуальної</strong> розмовної практики з
                    ролевими підказками, самовиправленням і розумними картками.
                  </p>
                </div>
              </div>

              {/* Interactive Sleep Sandwich toggle */}
              <div className="card-subtle space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold">
                    <Moon className="h-4 w-4" style={{ color: "var(--accent)" }} />
                    Обери, як ділити 30 хв (спробуй перемкнути):
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setScheduleDemo("split")}
                      className={
                        scheduleDemo === "split"
                          ? "btn-primary px-3 py-1 text-xs"
                          : "btn-secondary px-3 py-1 text-xs"
                      }
                    >
                      20 + 10 хв
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleDemo("full")}
                      className={
                        scheduleDemo === "full"
                          ? "btn-primary px-3 py-1 text-xs"
                          : "btn-secondary px-3 py-1 text-xs"
                      }
                    >
                      30 хв разом
                    </button>
                  </div>
                </div>

                {scheduleDemo === "split" ? (
                  <p className="text-secondary text-xs leading-relaxed">
                    <strong>«Сендвіч сну» (рекомендовано):</strong> ввечері 20
                    хв діалогу й Upgrade → <strong>нічний сон</strong> → зранку
                    10 хв повторення карток вголос. Дослідження показують{" "}
                    <strong>удвічі менше повторень</strong> для закріплення і в{" "}
                    <strong>2.6× кращу пам’ять</strong> через 6 місяців.
                  </p>
                ) : (
                  <p className="text-secondary text-xs leading-relaxed">
                    <strong>Суцільна сесія 30 хв:</strong> теж чудово працює!
                    Застосунок проведе тебе через усі 4 блоки за один присід, а
                    нові картки Upgrade автоматично перенесе на наступний ранок
                    після сну.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: Interactive 4-block Daily Timeline */}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-bold">
                  Як проходить одна сесія (натискай на блоки нижче)
                </h2>
                <p className="text-secondary mt-1 text-sm">
                  30 хвилин поділені на 4 короткі зміни активності, щоб увага не
                  падала і мозок не перевантажувався.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {DAILY_BLOCK_GUIDES.map((block) => {
                  const isSelected = block.id === selectedBlockId;
                  return (
                    <button
                      key={block.id}
                      type="button"
                      onClick={() => setSelectedBlockId(block.id)}
                      className="rounded-xl p-3 text-left transition"
                      style={{
                        backgroundColor: isSelected
                          ? "var(--accent-soft)"
                          : "var(--bg-subtle)",
                        border: `1.5px solid ${
                          isSelected ? "var(--accent)" : "var(--border-subtle)"
                        }`,
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`${toneBadgeClass(block.tone)} rounded-full px-2 py-0.5 text-[10px] font-bold`}
                        >
                          Крок {block.order}
                        </span>
                      </div>
                      <div className="mt-2 text-xs font-bold leading-snug">
                        {block.title.split("(")[0].trim()}
                      </div>
                      <div className="text-muted mt-1 text-[10px]">
                        {block.timeTag}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="card-subtle space-y-2.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold">
                    {activeBlock.order}. {activeBlock.title}
                  </div>
                  <span className="badge-neutral rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                    {activeBlock.timeTag}
                  </span>
                </div>
                <p className="text-secondary text-sm leading-relaxed">
                  {activeBlock.goal}
                </p>
                <div
                  className="flex items-start gap-2 rounded-xl px-3 py-2 text-xs"
                  style={{
                    backgroundColor: "var(--warning-bg)",
                    border: "1px solid var(--warning-border)",
                    color: "var(--warning-text)",
                  }}
                >
                  <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{activeBlock.tip}</span>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Hands-on Self-Repair Mini-Drill */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <span className="badge-warning inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
                  <Radar className="h-3.5 w-3.5" />
                  Міні-практика (0 API-токенів)
                </span>
                <h2 className="mt-2 text-lg font-bold">
                  Спробуй «Кімнату самовиправлення»
                </h2>
                <p className="text-secondary mt-1 text-sm">
                  Замість того щоб одразу показувати правильну відповідь, ми
                  даємо <strong>короткий промпт</strong>. Це змушує мозок самому
                  знайти й закріпити правильну форму.
                </p>
              </div>

              <div className="card-subtle space-y-2 p-4">
                <div className="text-muted text-[11px] font-semibold uppercase">
                  Твоя фраза з уявного діалогу
                </div>
                <div className="text-sm font-bold">
                  «Ich komme später, <span style={{ color: "var(--danger-text)" }}>weil ich habe einen Termin</span>.»
                </div>
                <div
                  className="rounded-lg px-3 py-2 text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent-text)",
                  }}
                >
                  💡 Промпт: перевір позицію дієслова після сполучника «weil».
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-secondary text-xs font-semibold">
                  Обери правильний варіант:
                </div>
                {REPAIR_OPTIONS.map((opt) => {
                  const isPicked = pickedRepairId === opt.id;
                  const styleObj = isPicked
                    ? opt.correct
                      ? {
                          backgroundColor: "var(--success-bg)",
                          borderColor: "var(--success-solid)",
                        }
                      : {
                          backgroundColor: "var(--danger-bg)",
                          borderColor: "var(--danger-solid)",
                        }
                    : {
                        backgroundColor: "var(--bg-subtle)",
                        borderColor: "var(--border-subtle)",
                      };

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPickedRepairId(opt.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border p-3 text-left text-sm transition"
                      style={styleObj}
                    >
                      <span className="font-medium">{opt.text}</span>
                      {isPicked &&
                        (opt.correct ? (
                          <CheckCircle2
                            className="h-4 w-4 shrink-0"
                            style={{ color: "var(--success-solid)" }}
                          />
                        ) : (
                          <XCircle
                            className="h-4 w-4 shrink-0"
                            style={{ color: "var(--danger-solid)" }}
                          />
                        ))}
                    </button>
                  );
                })}
              </div>

              {activeRepairOption && (
                <div
                  className={`${
                    activeRepairOption.correct ? "badge-success" : "badge-danger"
                  } rounded-xl p-3 text-xs leading-relaxed`}
                >
                  {activeRepairOption.feedback}
                </div>
              )}
            </div>
          )}

          {/* STEP 4: Hands-on Upgrade + FSRS Simulator */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <span className="badge-success inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
                  <Sparkles className="h-3.5 w-3.5" />
                  Upgrade Engine + Картки
                </span>
                <h2 className="mt-2 text-lg font-bold">
                  Як проста фраза стає природною й іде в пам’ять
                </h2>
              </div>

              <div className="card-subtle space-y-3 p-4">
                <div className="text-muted text-[11px] font-semibold uppercase">
                  Твоя проста B1-фраза
                </div>
                <div className="text-sm font-bold">
                  «Wir müssen bald eine Lösung machen.»
                </div>

                {!upgraded ? (
                  <button
                    type="button"
                    onClick={() => setUpgraded(true)}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-bold"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Зробити Upgrade
                  </button>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div
                      className="rounded-xl p-3 text-xs"
                      style={{
                        backgroundColor: "var(--accent-soft)",
                        border: "1px solid var(--accent-border)",
                      }}
                    >
                      <div
                        className="font-bold"
                        style={{ color: "var(--accent-text)" }}
                      >
                        Жива (Umgangssprache)
                      </div>
                      <p className="mt-1 font-medium">
                        «Wir müssen das echt bald mal in den Griff kriegen.»
                      </p>
                    </div>
                    <div
                      className="rounded-xl p-3 text-xs"
                      style={{
                        backgroundColor: "var(--success-bg)",
                        border: "1px solid var(--success-border)",
                      }}
                    >
                      <div
                        className="font-bold"
                        style={{ color: "var(--success-text)" }}
                      >
                        Сильна / Іспит (Bildungssprache)
                      </div>
                      <p className="mt-1 font-medium">
                        «Wir müssen <strong>zeitnah Abhilfe schaffen</strong>.»
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="card-subtle space-y-2 p-4">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <BookOpen className="h-4 w-4" style={{ color: "var(--accent)" }} />
                  Миттєвий переклад дотиком → у Картки
                </div>
                <p className="text-secondary text-xs leading-relaxed">
                  Торкнися <strong>будь-якого німецького слова</strong> у діалозі,
                  аудіюванні чи вправах — переклад з’явиться миттєво (з розбором
                  відокремлюваних дієслів типу <em>fangen … an → anfangen</em> та
                  складних слів <em>Komposita</em>). Однією кнопкою додавай його
                  у <strong>Картки</strong> з повторенням після сну.
                </p>
              </div>

              <div className="card-subtle space-y-3 p-4">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Volume2 className="h-4 w-4" style={{ color: "var(--accent)" }} />
                  Золоте правило карток: завжди промовляй фразу вголос!
                </div>
                <p className="text-secondary text-xs">
                  Натисни оцінку, щоб побачити, як розумне повторення підбере дату
                  наступного разу:
                </p>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {FSRS_SIM_OPTIONS.map((opt) => (
                    <button
                      key={opt.rating}
                      type="button"
                      onClick={() => setPickedFsrsRating(opt.rating)}
                      className={`${opt.cls} flex flex-col items-center rounded-xl py-2.5 text-xs font-bold transition ${
                        pickedFsrsRating === opt.rating
                          ? "ring-2 ring-offset-1"
                          : "opacity-90 hover:opacity-100"
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="mt-0.5 text-[10px] opacity-85">
                        {opt.interval}
                      </span>
                    </button>
                  ))}
                </div>

                {activeFsrsOption && (
                  <div className="text-secondary text-xs">
                    <strong>Наступне повторення через {activeFsrsOption.interval}:</strong>{" "}
                    {activeFsrsOption.note}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 5: Interactive App Map */}
          {step === 4 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-bold">
                  Карта застосунку (натисни на будь-який розділ)
                </h2>
                <p className="text-secondary mt-1 text-sm">
                  Усі основні розділи — в нижньому меню, а <strong>Радар</strong>{" "}
                  та <strong>Студія</strong> — у верхньому правому куті.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {sectionGuides.map((sec) => {
                  const isActive = sec.id === selectedSectionId;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setSelectedSectionId(sec.id)}
                      className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                        isActive ? "btn-primary" : "btn-secondary"
                      }`}
                    >
                      {sec.label}
                    </button>
                  );
                })}
              </div>

              <div className="card-subtle space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-bold">{activeSection.label}</span>
                  <span className="badge-accent rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                    {activeSection.id === "radar" || activeSection.id === "studio"
                      ? "Верхнє меню"
                      : "Нижнє меню"}
                  </span>
                </div>
                <div className="space-y-2 text-xs leading-relaxed sm:text-sm">
                  <div>
                    <strong>Що це:</strong>{" "}
                    <span className="text-secondary">{activeSection.what}</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <Clock
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: "var(--accent)" }}
                    />
                    <span>
                      <strong>Коли відкривати:</strong>{" "}
                      <span className="text-secondary">{activeSection.when}</span>
                    </span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <TrendingUp
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: "var(--success-solid)" }}
                    />
                    <span>
                      <strong>Який результат:</strong>{" "}
                      <span className="text-secondary">{activeSection.result}</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 6: Interactive Realistic Timeline & 3 Golden Rules */}
          {step === 5 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-bold">
                  Чесний прогноз і 3 правила успіху
                </h2>
                <p className="text-secondary mt-1 text-sm">
                  Без маркетингових обіцянок «вільна німецька за 3 тижні» —
                  прокрути свій ритм і подивись реальний горизонт:
                </p>
              </div>

              <div className="card-subtle space-y-3.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-bold">
                    <Calendar className="h-4 w-4" style={{ color: "var(--accent)" }} />
                    Днів на тиждень (по 30 хв):
                  </span>
                  <div className="flex gap-1.5">
                    {[4, 5, 6].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDaysPerWeek(d)}
                        className={
                          daysPerWeek === d
                            ? "btn-primary px-3 py-1 text-xs font-bold"
                            : "btn-secondary px-3 py-1 text-xs font-bold"
                        }
                      >
                        {d} дн
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Headphones
                      className="h-4 w-4"
                      style={{ color: "var(--success-solid)" }}
                    />
                    Фонове аудіо i+1 у дорозі (+30 хв/день)
                  </span>
                  <input
                    type="checkbox"
                    checked={withRoadAudio}
                    onChange={(e) => setWithRoadAudio(e.target.checked)}
                    className="h-4 w-4 rounded accent-emerald-600"
                  />
                </label>

                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="badge-accent rounded-xl p-2.5">
                    <div className="text-[10px] font-semibold uppercase">
                      До {estimate.nextMilestoneLabel}
                    </div>
                    <div className="mt-0.5 text-lg font-extrabold">
                      ~{estimate.monthsToNextMilestone} міс
                    </div>
                  </div>
                  <div className="badge-neutral rounded-xl p-2.5">
                    <div className="text-[10px] font-semibold uppercase">
                      До C1
                    </div>
                    <div className="mt-0.5 text-lg font-extrabold">
                      ~{estimate.monthsToC1} міс
                    </div>
                  </div>
                  <div className="badge-success rounded-xl p-2.5">
                    <div className="text-[10px] font-semibold uppercase">
                      Говоріння/рік
                    </div>
                    <div className="mt-0.5 text-lg font-extrabold">
                      {estimate.annualSpeakingHours} год
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="text-muted font-bold uppercase tracking-wider">
                  3 золоті правила
                </div>
                <div className="card-subtle flex items-start gap-2.5 p-3">
                  <Repeat
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: "var(--accent)" }}
                  />
                  <span>
                    <strong>1. Говори вголос.</strong> Навіть картки і
                    самовиправлення працюють лише тоді, коли ти артикулюєш фразу.
                  </span>
                </div>
                <div className="card-subtle flex items-start gap-2.5 p-3">
                  <Calendar
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: "var(--success-solid)" }}
                  />
                  <span>
                    <strong>2. Тримай тижневий ритм 5–6/7.</strong> Пропуск
                    одного дня нічого не ламає — просто компенсуй на вихідних.
                  </span>
                </div>
                <div className="card-subtle flex items-start gap-2.5 p-3">
                  <Settings
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: "var(--warning-solid)" }}
                  />
                  <span>
                    <strong>3. Змінюй фазу, коли готовий.</strong> У вкладці{" "}
                    <em>Студія</em> ти будь-коли можеш змінити свій рівень, голос
                    чи інтереси — і будь-коли переглянути цей туторіал із
                    головної сторінки.
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Navigation Controls */}
        <div
          className="flex shrink-0 flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          {/* Step Dots */}
          <div className="flex items-center justify-center gap-1.5 sm:justify-start">
            {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`Крок ${idx + 1}: ${STEP_TITLES[idx]}`}
                className="h-2.5 rounded-full transition-all"
                style={{
                  width: idx === step ? "22px" : "10px",
                  backgroundColor:
                    idx === step
                      ? "var(--accent)"
                      : idx < step
                      ? "var(--success-solid)"
                      : "var(--border-strong)",
                }}
              />
            ))}
          </div>

          <div className="flex items-center justify-end gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="btn-secondary inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Назад
              </button>
            )}

            {step < TOTAL_STEPS - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold"
              >
                Далі
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onFinish}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Зрозуміло — почати!
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
