import Link from "next/link";
import { notFound } from "next/navigation";
import { RichText } from "@/components/poligon/RichText";
import { PageHeader } from "@/components/ui/page-header";
import examples from "@/content/poligon/v-fault-examples.json";
import { getPoligonUser } from "@/lib/poligon/server";

export const metadata = { title: "Примеры заполнения приложения 7 · Модуль В" };

export default async function VFaultExamplesPage() {
  if (!(await getPoligonUser())) notFound();

  return (
    <article className="mx-auto max-w-[900px]">
      <PageHeader
        eyebrow={<Link href="/poligon/v" className="hover:underline">← Модуль В</Link>}
        title="Приложение 7. Отчёт о неисправности"
        description={examples.title}
      />
      <div className="surface-card mb-6 space-y-3 p-4 leading-relaxed sm:p-6">
        {examples.introduction.map((paragraph) => (
          <p key={paragraph}><RichText text={paragraph} /></p>
        ))}
      </div>
      <div className="space-y-6">
        {examples.groups.map((group) => (
          <section key={group.title} className="space-y-2">
            <h2 className="text-lg font-semibold">{group.title}</h2>
            {group.cards.map((card) => (
              <details key={card.title} className="surface-card p-4 sm:p-5">
                <summary className="cursor-pointer rounded-sm font-semibold [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-4">
                  {card.title}
                </summary>
                <div className="mt-4 space-y-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
                  {[
                    ["Диагностика", card.diagnosis],
                    ["Выполненное действие", card.action],
                    ["Проверка после устранения", card.verification],
                  ].map(([label, text]) => (
                    <section key={label} className="space-y-1">
                      <h3 className="font-semibold text-[var(--text)]">{label}</h3>
                      <p><RichText text={text} /></p>
                    </section>
                  ))}
                </div>
              </details>
            ))}
          </section>
        ))}
      </div>
      <Link href="/poligon/v" className="mt-6 inline-block font-medium underline">← Модуль В</Link>
    </article>
  );
}
