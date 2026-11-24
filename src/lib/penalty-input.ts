/** Проверка формы одинакова для запросов из браузера и прямых вызовов API. */
export function parsePenaltyInput(body: Record<string, unknown>) {
  const { targetId, reason, type, scope = "SCHOOL", seriesId } = body;
  const amount = typeof body.amount === "string" ? body.amount.replace(",", ".") : body.amount;
  const abs = Math.abs(Number(amount));
  if (typeof targetId !== "string" || !targetId || typeof reason !== "string" || !reason.trim()) {
    throw new Error("Заполните все поля");
  }
  if (!Number.isFinite(abs) || abs < 0.1) throw new Error("Сумма от 0,1");
  if (type !== undefined && type !== "penalty" && type !== "bonus") throw new Error("Неизвестный тип корректировки");
  if (scope !== "SCHOOL" && scope !== "SERIES") throw new Error("Неизвестный зачёт очков");
  if (scope === "SERIES") {
    if (type === "bonus") throw new Error("Для мини-сезона доступно только списание");
    if (typeof seriesId !== "string" || !seriesId) throw new Error("Выберите мини-сезон");
    if (Math.abs(abs * 10 - Math.round(abs * 10)) > 1e-8) {
      throw new Error("Укажите сумму с точностью до десятых");
    }
  }
  return {
    targetId,
    amount: type === "bonus" ? abs : -abs,
    reason: reason.trim(),
    seriesId: scope === "SERIES" ? seriesId as string : undefined,
  };
}
