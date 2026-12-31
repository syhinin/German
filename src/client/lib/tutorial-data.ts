import type { Phase } from "../../shared/types";

export function getTutorialStorageKey(userId: string): string {
  return `deutsch_sprint_tutorial_done_${userId}`;
}

export interface TimelineEstimate {
  nextMilestoneLabel: string;
  monthsToNextMilestone: number;
  monthsToC1: number;
  annualSpeakingHours: number;
  groupCourseSpeakingHours: number;
  activeHoursPerMonth: number;
}

/**
 * Realistic planning model based on Goethe/FSI/Cambridge guided-hour benchmarks
 * adapted for 30 min/day high-density deliberate AI speaking practice.
 */
export function estimateTimelineMonths(
  daysPerWeek: number,
  withRoadAudio: boolean,
  currentPhase: Phase
): TimelineEstimate {
  const safeDays = Math.min(7, Math.max(1, daysPerWeek));
  const activeHoursPerMonth = Number((safeDays * 0.5 * 4.333).toFixed(1));
  const audioMultiplier = withRoadAudio ? 0.76 : 1.0;

  // Base isolated active hours needed per stage (without external DACH immersion)
  const stageHours: Record<Phase, number> = {
    0: 220, // A2 -> B1
    1: 300, // B1 -> B2
    2: 380, // B2 -> C1
  };

  const nextHours = stageHours[currentPhase] * audioMultiplier;
  let remainingToC1 = 0;
  for (let p = currentPhase; p <= 2; p++) {
    remainingToC1 += stageHours[p as Phase];
  }
  remainingToC1 *= audioMultiplier;

  const monthsToNextMilestone = Math.max(
    1,
    Math.round(nextHours / activeHoursPerMonth)
  );
  const monthsToC1 = Math.max(
    monthsToNextMilestone,
    Math.round(remainingToC1 / activeHoursPerMonth)
  );

  // ~10 min of pure speaking/day with AI correction
  const annualSpeakingHours = Math.round((safeDays * 10 * 52) / 60);

  return {
    nextMilestoneLabel:
      currentPhase === 0 ? "B1" : currentPhase === 1 ? "B2" : "C1",
    monthsToNextMilestone,
    monthsToC1,
    annualSpeakingHours,
    groupCourseSpeakingHours: 23,
    activeHoursPerMonth,
  };
}

export interface DailyBlockGuide {
  id: string;
  order: string;
  timeTag: string;
  title: string;
  goal: string;
  tip: string;
  tone: "accent" | "warning" | "success" | "neutral";
}

export const DAILY_BLOCK_GUIDES: DailyBlockGuide[] = [
  {
    id: "dialogue",
    order: "1",
    timeTag: "Вечір · 10–12 хв",
    title: "Живий AI-діалог (Pushed Output)",
    goal: "Ти говориш голосом у реальному сценарії (офіс, оренда, дебати). Будь-яке німецьке слово можна торкнутися для миттєвого перекладу (0 мс + розбір граматики та відокремлюваних дієслів) і зберегти у Картки після сну. Під репліками AI також є прихована кнопка «Переклад».",
    tip: "Не бійся помилятися — мозок вчиться саме тоді, коли ти сам формулюєш думку під легким тиском часу.",
    tone: "accent",
  },
  {
    id: "repair",
    order: "2",
    timeTag: "Вечір · 4–5 хв",
    title: "Кімната самовиправлення (3 помилки)",
    goal: "Після діалогу застосунок відбирає лише 3 найважливіші помилки. Спершу дає підказку (промпт), і ти сам виправляєш фразу вголос.",
    tip: "Це руйнує «зацементовані» помилки B1 (порядок слів, відмінки, артиклі) значно краще, ніж просте читання звіту.",
    tone: "warning",
  },
  {
    id: "upgrade",
    order: "3",
    timeTag: "Вечір · 3–4 хв",
    title: "Upgrade Engine → у Картки",
    goal: "Твої власні прості фрази перетворюються на природну розмовну й сильну офіційну німецьку. Обираєш 1–2 чанки й відправляєш у Картки на ранок.",
    tip: "Картка, створена з твоєї щойно сказаної думки, запам’ятовується в рази глибше за чужі списки слів.",
    tone: "success",
  },
  {
    id: "sleep-fsrs",
    order: "4",
    timeTag: "Ранок після сну · 5–10 хв",
    title: "🌙 Сон + Картки вголос",
    goal: "Вночі мозок закріплює вечірні фрази. Зранку ти швидко пригадуєш і промовляєш чанки вголос із артиклем чи прийменником.",
    tip: "Сон між двома сесіями вдвічі зменшує кількість потрібних повторень (ефект «Сендвіча сну»).",
    tone: "neutral",
  },
];

export interface AppSectionGuide {
  id: string;
  label: string;
  what: string;
  when: string;
  result: string;
  tone: "accent" | "success" | "warning" | "neutral";
}

export function getAppSectionGuides(phase: Phase): AppSectionGuide[] {
  const target = phase === 0 ? "B1" : phase === 1 ? "B2" : "C1";
  return [
    {
      id: "today",
      label: "Сьогодні",
      what: "Головний екран: твій план дня з 4 блоків, тижневий ритм (без карального стріку), вибір сценарію і кнопка цього туторіалу.",
      when: "Щодня — починай саме звідси.",
      result: "Чітко знаєш, що зробити за 30 хв без зайвих роздумів.",
      tone: "accent",
    },
    {
      id: "monologue",
      label: "Монолог",
      what: "Тренажер швидкості (2→1.5→1 або 3→2→1.5 хв) із 60-секундним піт-стопом, підрахунком пауз (VAD) і «Машиною часу».",
      when: "1–2 рази на тиждень (наприклад, у вівторок).",
      result: "Менше пауз, вища швидкість і реальний аудіо-доказ прогресу через місяці.",
      tone: "accent",
    },
    {
      id: "listening",
      label: "Слухання",
      what: "Короткі живі німецькі уривки (de-DE), режим Single-Pass із паузою/продовженням аудіо, Selective Shadowing (1.25x → 1.0x), миттєвий переклад слів у транскрипті та i+1 подкаст у дорогу.",
      when: "2–3 рази на тиждень + фоновий подкаст у дорозі.",
      result: "Впевнене сприйняття швидкого темпу на слух із першого разу.",
      tone: "success",
    },
    {
      id: "practice",
      label: `Вправи ${target}`,
      what: `Інтерлівінг-арена (перемішана граматика зі стартом таймера за кнопкою), Register-Flip (колезі vs керівнику), Письмо та симуляція Goethe/telc ${target}.`,
      when: "2–3 рази на тиждень по 5–15 хв.",
      result: `Точність конструкцій і реальна готовність до формату іспиту ${target} (буфер ≥72%).`,
      tone: "warning",
    },
    {
      id: "fsrs",
      label: "Картки",
      what: "Розумні флешкартки з цілісними фразами (інтервальне повторення з ретенцією 90%) — із прихованою підказкою за кнопкою та швидким додаванням нових слів дотиком у будь-якому тексті.",
      when: "Щоранку на 5–6 хв (~25–35 карток).",
      result: "~1560 закріплених живих конструкцій на рік без перевантаження.",
      tone: "success",
    },
    {
      id: "radar",
      label: "Радар",
      what: "Топ-3 твоїх стійких помилок, які AI відстежує в кожному діалозі, календар ритму за останні 4 тижні (Пн–Нд), а також Місячний підсумок і 15-хвилинний чекпоінт наприкінці місяця.",
      when: "Раз на тиждень та в кінці кожного місяця.",
      result: "Помилки перестають повторюватися на автоматі й переходять у «Вирішено».",
      tone: "warning",
    },
    {
      id: "studio",
      label: "Студія",
      what: "Налаштування твоєї фази (A2→B1 / B1→B2 / B2→C1), режиму 20+10 / 15+15 / 30 хв, голосу озвучення, персональних нагадувань у Telegram (ранок, вечір, місячний підсумок, час і дні), імпорту пакетів Gemini Pro та запрошень для власника.",
      when: "Коли хочеш змінити рівень, темп, нагадування чи додати нові теми.",
      result: "Застосунок повністю підлаштований під твої інтереси й цілі.",
      tone: "neutral",
    },
  ];
}
