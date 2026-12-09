import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { PageHeader } from "@/components/ui/page-header";
import { quickCards } from "@/lib/poligon/v-quick-cards";
import { VFaultChecklists } from "@/components/poligon/VFaultChecklists";

export const metadata = { title: "Быстрые поломки — тренер" };

export default async function QuickPcPage({ searchParams }: { searchParams: Promise<{ fault?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/profile");
  const { fault: faultId } = await searchParams;
  const selected = quickCards.find(card => card.fault.id === faultId) ?? quickCards[0];
  const { fault, real, actualFixes } = selected;
  const categories = [...new Set(quickCards.map(card => card.fault.category))];
  const verification = fault.checks.filter(check => check.verification);

  return <div className="mx-auto max-w-[900px] space-y-5">
    <PageHeader eyebrow={<Link href="/admin/poligon/pc" className="hover:underline">← Практика на ПК</Link>}
      title="Быстрая тренировка с поломками"
      description="Выбери поломку, сообщи Ярику симптом и проведи короткий разбор. Здесь ничего не нужно отмечать." />
    <section className="surface-card p-4">
      <form action="/admin/poligon/pc/quick" method="get" className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-1 flex-col gap-2 font-medium" htmlFor="quick-fault">Поломка
          <select id="quick-fault" name="fault" defaultValue={fault.id} className="min-w-0 rounded-[var(--radius-control)] border border-[var(--border-field)] bg-[var(--surface)] p-2 font-normal">
            {categories.map(category => <optgroup key={category} label={category}>
              {quickCards.filter(card => card.fault.category === category).map(card => <option key={card.fault.id} value={card.fault.id}>
                {card.fault.cause} · {card.real ? "можно на ПК" : "учебный разбор"}
              </option>)}
            </optgroup>)}
          </select>
        </label>
        <button className="rounded-[var(--radius-control)] bg-[var(--control)] px-4 py-2 font-medium hover:bg-[var(--control-hover)]">Открыть карточку</button>
      </form>
    </section>

    <article className="surface-card space-y-4 p-4 sm:p-5">
      <header><p className="text-sm text-[var(--text-3)]">{real ? "Можно воспроизвести на тестовом ПК" : "Устный разбор или симулятор"}</p>
        <h2 className="text-xl font-semibold">{fault.cause}</h2></header>
      <section>
        <h3 className="font-semibold">{real ? "Подготовь поломку" : "Как выдать задание"}</h3>
        {real ? <>
          <p className="text-sm">Если нужно менять подключение кабелей, сначала обесточь оборудование. Настройки Windows и меню монитора проверяй на этапе настройки.</p>
          <ol className="list-decimal space-y-1 py-1 pl-5 text-sm">
            <li>{real.equipment}</li><li>{real.create}</li><li>Проверь симптом: {real.reproduce}</li>
          </ol>
        </> : <p className="text-sm">Зачитай симптом и выдавай результаты проверок из чек-листа по одному, когда Ярик сам их предложит.</p>}
      </section>
      <section className="rounded-[var(--radius-control)] bg-[var(--surface-muted)] p-3">
        <h3 className="font-semibold">Что сказать Ярику</h3>
        <blockquote className="text-sm">«{fault.symptom} Найди причину, предложи исправление и покажи, как проверишь результат».</blockquote>
      </section>
      <section>
        <h3 className="font-semibold">Что проконтролировать</h3>
        <ol className="list-decimal space-y-2 py-1 pl-5 text-sm">
          {real?.checks?.map(check => <li key={check}>{check}.</li>)}
          {!real?.checks && fault.checks.filter(check => !check.verification).map(check => <li key={check.label}>
            {check.label}{check.command && <> (<code>{check.command}</code>)</>}. Ожидаемый результат: {check.before}
          </li>)}
          <li>Ярик объясняет причину по признакам, затем исправляет. Подходит: {(real ? actualFixes : selected.fixes).join(" или ")}.</li>
          {verification.map(check => <li key={check.label}>{check.label}. {check.after}</li>)}
        </ol>
        <p className="text-sm text-[var(--text-2)]">{fault.explanation}</p>
        <Link className="mt-2 inline-block text-sm underline" href={`#fault-${fault.id}`}>Утилиты и проверка по критериям в чек-листе ниже</Link>
        <details className="mt-2"><summary className="cursor-pointer">Подсказка, если застрял</summary><p className="mt-1 text-sm">{fault.hint}</p></details>
      </section>
      {real && <p className="text-sm"><strong>После занятия.</strong> {real.restore}</p>}
    </article>

    <VFaultChecklists mentor />
  </div>;
}
