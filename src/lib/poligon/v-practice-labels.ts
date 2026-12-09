export const activityNames = {
  prep: "Подготовка рабочего места", fault: "Случайная неисправность", cmd: "Диагностические команды",
  where: "Пути Windows и разъёмы", docs: "Технические документы", safety: "Охрана труда", full: "Полный прогон",
};

export const documentFields = {
  station: "Рабочее место",
  date: "Дата начала по Москве",
  conclusion: "Акт · заключение о техническом состоянии",
  symptom: "Симптом",
  cause: "Причина",
  diagnosis: "Этапы диагностики — что проверил и что обнаружил",
  actions: "Выполненные действия — что изменил",
  verification: "Проверка результата — как убедился, что заработало",
  recommendation: "Рекомендации по этой неисправности",
};

export const mentorUtilities = ["Диспетчер устройств", "ipconfig", "ping", "nslookup", "Сетевые подключения",
  "Параметры Windows", "Панель «Звук»", "Просмотр событий", "dxdiag", "Диспетчер задач"];

export const reportSections: ReadonlyArray<{ title: string; fields: ReadonlyArray<readonly [string, string]> }> = [
  { title: "1. Общие сведения", fields: [
    ["started", "Время начала диагностики"], ["found", "Время обнаружения неисправности"],
    ["restored", "Время устранения неисправности"], ["repairDuration", "Общее время устранения"],
    ["diagnosticUtilities", "Использованные диагностические утилиты"],
  ] },
  { title: "2. Описание неисправности", fields: [
    ["faultType", "Тип неисправности"], ["symptom", "Внешние признаки"],
    ["cause", "Предполагаемая причина"], ["impact", "Влияние на работу"],
  ] },
  { title: "3. Диагностика", fields: [
    ["methods", "Использованные методы диагностики"], ["diagnosticTools", "Использованные утилиты / инструменты"],
    ["diagnosis", "Этапы диагностики"],
  ] },
  { title: "4. Устранение неисправности", fields: [
    ["actions", "Выполненные действия"], ["changes", "Заменённые компоненты / настройки"], ["repairTools", "Использованные инструменты"],
  ] },
  { title: "5. Результат", fields: [
    ["eliminated", "Неисправность устранена"], ["operational", "Работоспособность восстановлена"],
    ["verification", "Проверка после устранения"],
  ] },
  { title: "6. Рекомендации", fields: [
    ["recommendation", "Профилактические меры"], ["remarks", "Дополнительные замечания"],
  ] },
] as const;

export const documentExtraFields = ["contestant", "faults", "actRecommendation", "readiness",
  ...reportSections.flatMap(section => Array.from(section.fields, ([key]) => key))];
