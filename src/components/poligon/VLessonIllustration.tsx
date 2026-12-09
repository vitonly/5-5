const descriptions: Record<string, string> = {"v-l1": "Модуль В: что сдаём", "v-l2": "Подключение: соединяем по назначению", "v-l3": "Драйвер: сначала состояние", "v-l4": "Сеть: проверяем разные уровни", "v-l5": "Звук: вход и выход различаются", "v-l6": "Клиент: окно открыто — не финал", "v-l7": "Корпус и измерения: границы действий", "v-l8": "Алгоритм: факт раньше исправления", "v-l9": "Диагностика и действие в отчёте", "v-l10": "Безопасность — часть работы"};
export function VLessonIllustration({ lessonId }: { lessonId: string }) {
  const id = lessonId === "v-l0-network" ? "network-basics" : lessonId;
  const description = lessonId === "v-l0-network" ? "IP — адрес ПК; маска — границы сети; шлюз — путь наружу; DNS — имя в адрес" : descriptions[id];
  if (!description) return null;
  return <figure className="mb-5 max-w-[484px]"><img className="h-auto w-full" width={484} src={`/poligon-v-guide/${id}.svg`} alt={description} /><figcaption className="mt-2 text-sm">Учебная схема: {description}. Параметры и разрешённые действия определяются заданием.</figcaption></figure>;
}
