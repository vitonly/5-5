import "server-only";
import Link from "next/link";
import content from "@/content/poligon/v-detailed-checklists.json";
import { V_GUIDE_SECTIONS } from "@/content/poligon/v-guide-sections";
import { Blocks } from "./Blocks";

const foundationDiagrams: Record<string, { id: string; description: string }> = {
  "Как узнать правильный DNS и маску: ответ по вашим документам": {
    id: "dns-profile",
    description: "Сверь текущий вывод ipconfig с выданным профилем, затем проверь результат изменения.",
  },
  "Маршрут «не открывается сайт / не подключается игра»": {
    id: "network-route",
    description: "Проверь кабель, состояние адаптера, сетевой профиль и разрешение имени по порядку.",
  },
};

export function VFaultChecklists({ mentor = false }: { mentor?: boolean }) {
  return <section id="checklist" className="space-y-5">
    <header className="surface-card space-y-3 p-4 sm:p-6">
      <h2 className="text-xl font-semibold">Понимаю → проверяю → исправляю</h2>
      <p>Сначала выбери маршрут по симптому. Названия причин ниже нужны для обучения, а не для угадывания ответа заранее.</p>
      <p className="text-sm">Каждый шаг: действие, пример объяснения, смысл проверки и следующая ветка. Говори только о том, что действительно проверил.</p>
      <nav aria-label="Разделы пособия" className="flex flex-wrap gap-3 text-sm">
        <a className="underline" href="#v-foundations">Объяснение с нуля</a>
        <a className="underline" href="#v-fault-cards">18 карточек</a>
        <a className="underline" href="#v-documentation">Как заполнить отчёт</a>
      </nav>
    </header>
    <section id="v-foundations" className="space-y-3">
      {V_GUIDE_SECTIONS.map(section => {
        const diagram = foundationDiagrams[section.title];
        return <details key={section.title} className="surface-card p-4 sm:p-5">
          <summary className="cursor-pointer font-semibold">{section.title}</summary>
          <div className="mt-4">
            {diagram && <img className="mb-4 h-auto w-full max-w-[484px]" width={484} src={`/poligon-v-guide/${diagram.id}.svg`} alt={diagram.description} />}
            <Blocks blocks={section.blocks} />
          </div>
        </details>;
      })}
    </section>
    <section id="v-fault-cards" className="space-y-3">
      <h2 className="text-lg font-semibold">Карточки: от проверки к исправлению</h2>
      {content.cards.map((card,index) => <details key={card.id} id={`fault-${card.id}`} className="surface-card p-4 sm:p-5">
        <summary className="cursor-pointer break-words font-semibold">{index + 1}. {card.title}</summary>
        <div className="mt-4 space-y-4 text-sm leading-relaxed">
          <p><strong>Симптом:</strong> {card.symptom}</p>
          <p><strong>Начинаю:</strong> «При попытке … происходит … . Причину пока не установил».</p>
          <figure className="max-w-[484px]"><img className="h-auto w-full" width={484} src={`/poligon-v-guide/${card.id}.svg`} alt={`${card.before.join('. ')}. Затем: ${card.after.join('. ')}`} /><figcaption className="mt-1 text-xs">Учебная схема; фактические названия устройств и параметры берём из задания.</figcaption></figure>
          {card.checks.map((step,n) => <section key={n} className="space-y-2 border-l-4 border-[var(--border)] pl-4">
            <h3 className="font-semibold">Шаг {n + 1}. Проверка</h3>
            <p><strong>Делаю:</strong> {step.do}</p>
            <p className="rounded-lg bg-[var(--surface-muted)] p-3"><strong>Говорю:</strong> «{step.say}»</p>
            <p><strong>Зачем:</strong> {step.why}</p>
            <p><strong>Что дальше:</strong> {step.next}</p>
          </section>)}
          <section className="space-y-2"><h3 className="font-semibold">Исправляю</h3><p>{card.fix}</p><p><strong>Говорю:</strong> «Причина подтверждена: … . Восстанавливаю … по условиям задания».</p></section>
          <section className="space-y-2"><h3 className="font-semibold">Проверяю результат</h3><p>{card.test}</p><p><strong>Говорю:</strong> «Повторил исходное действие: … . Результат: …».</p></section>
          <section className="space-y-2 rounded-lg bg-[var(--surface-muted)] p-3"><h3 className="font-semibold">Пример записи — только если так и было</h3><p>{card.note}</p></section>
          {mentor && card.id !== "driver-example" && <Link className="inline-block underline" href={`/admin/poligon/pc/quick?fault=${card.id}`}>Карточка занятия с наставником</Link>}
        </div>
      </details>)}
    </section>
    <section id="v-documentation" className="surface-card space-y-3 p-4 sm:p-5">
      <h2 className="text-lg font-semibold">Проверка и изменение — разные записи</h2>
      <p><strong>Диагностика:</strong> «В mmsys.cpl обнаружил выбранный выход HDMI; гарнитура доступна».</p>
      <p><strong>Выполненные действия:</strong> «Выбрал нужную гарнитуру как выход».</p>
      <p><strong>Проверка:</strong> «Системный тест и звук приложения слышны именно в гарнитуре».</p>
      <p>Сохрани фактические времена начала, обнаружения и восстановления. Не записывай непроведённые проверки. Самоотметка ученика не заменяет наблюдение наставника на настоящем ПК.</p>
      <p><Link className="font-semibold underline" href="/poligon/v/appendix-7">Примеры заполнения приложения 7</Link></p>
      <Link className="inline-block underline" href="/poligon/v/test/v-tr-docs#source-files">Самостоятельное задание и пустые формы приложений 7 и 8</Link>
    </section>
  </section>;
}
