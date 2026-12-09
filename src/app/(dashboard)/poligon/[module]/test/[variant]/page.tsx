/*
 * Задание полигона перед стартом: текст задания, исходные файлы, что сдать и за что баллы.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getPoligonUser } from "@/lib/poligon/server";
import { canReadVChecklists } from "@/lib/poligon/v-checklist-access";
import {
  fmtMinutes,
  fmtPoints,
  getModule,
  getVariant,
  maxPoints,
  variantTasks,
} from "@/lib/poligon/core";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Blocks } from "@/components/poligon/Blocks";
import { CriteriaPreview } from "@/components/poligon/CriteriaPreview";
import { StartAttemptButton } from "@/components/poligon/StartAttemptButton";
import { NoAccess } from "@/components/poligon/NoAccess";
import { isBPractice } from "@/lib/poligon/b-practice";
import { BPracticeStart } from "@/components/poligon/BPracticeStart";

export const dynamic = "force-dynamic";

export default async function VariantPage({
  params,
}: {
  params: Promise<{ module: string; variant: string }>;
}) {
  const user = await getPoligonUser();
  if (!user) return <NoAccess />;
  const { module: code, variant: variantId } = await params;
  const mod = getModule(code);
  const variant = mod ? getVariant(mod, variantId) : null;
  if (!mod || !variant) notFound();

  const tasks = variantTasks(mod.code, variant);
  const [running, available] = await Promise.all([
    prisma.poligonAttempt.findFirst({
      where: { userId: user.id, variantId: variant.id, status: "IN_PROGRESS" },
      select: { id: true },
    }),
    prisma.poligonVariantFile.findMany({
      where: { variantId: variant.id === "b-official-two-day" ? { in: [variant.id, "b-chempionat"] } : variant.id },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const assigned = available.filter(f => f.variantId === variant.id);
  // Старое приложение 9 уже могло быть прикреплено: не заставляем загружать его повторно.
  const uploaded = assigned.length ? assigned : available;
  const championship = variant.kind === "championship";
  const sourceFiles = variant.id === "v-tr-docs" && !canReadVChecklists(user) ? [] : variant.sourceFiles;
  // Файлы, которые тренер должен приложить сам, а ещё не приложил
  const missing =
    sourceFiles.some((f) => !f.builtinUrl) &&
    uploaded.length === 0;

  return (
    <div className="mx-auto max-w-[860px]">
      <PageHeader
        eyebrow={
          <Link
            href={`/poligon/${mod.code}?tab=${variant.kind === "trainer" ? "learn" : "test"}`}
            className="hover:underline"
          >
            ← Модуль {mod.letter} ·{" "}
            {variant.kind === "trainer" ? "Подготовка" : "Тестирование"}
          </Link>
        }
        title={variant.title}
        description={variant.summary}
      />
      <div className="mb-5 flex flex-wrap gap-1.5">
        <Badge variant={championship ? "danger" : "default"}>
          {championship
            ? "Жёсткий таймер"
            : variant.kind === "trainer"
              ? "Тренажёр · мягкий таймер"
              : "Мягкий таймер"}
        </Badge>
        <Badge>{fmtMinutes(variant.minutes)}</Badge>
        <Badge variant="points">до {fmtPoints(maxPoints(tasks))} баллов</Badge>
      </div>

      {variant.id === "b-official-two-day" && missing && user.role === "ADMIN" && (
        <p className="surface-card mb-4 p-4">Прикрепите приложение 9: <Link className="underline" href="/admin/poligon#variant-files">Профессионалы → Файлы заданий → Официальный прогон Б</Link>. Учебные ответы к нему не применяются.</p>
      )}
      <section className="surface-card mb-4 p-4 min-[720px]:p-6">
        <h2 className="mb-3 text-[18px]">Задание</h2>
        <Blocks blocks={variant.brief} />
      </section>

      {(sourceFiles.length > 0 || uploaded.length > 0) && (
        <section id="source-files" className="surface-card mb-4 p-4 min-[720px]:p-6">
          <h2 className="mb-3 text-[18px]">Исходные файлы</h2>
          <ul className="flex flex-col gap-2 text-[15px]">
            {sourceFiles
              .filter((f) => f.builtinUrl)
              .map((f) => (
                <li key={f.label}>
                  <a
                    className="font-medium text-[var(--points-ink)] underline"
                    href={f.builtinUrl}
                    download
                  >
                    {f.label}
                  </a>
                </li>
              ))}
            {uploaded.map((f) => (
              <li key={f.id}>
                <a
                  className="font-medium text-[var(--points-ink)] underline"
                  href={f.url}
                  download
                >
                  {f.label}
                </a>
              </li>
            ))}
          </ul>
          {missing && (
            <p className="mt-2 text-[14px] text-[var(--warning-ink)]">
              Тренер ещё не приложил файлы к этому заданию — напиши ему перед
              стартом.
            </p>
          )}
        </section>
      )}

      <section className="surface-card mb-4 p-4 min-[720px]:p-6">
        <h2 className="mb-3 text-[18px]">Что сдать</h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px] text-[var(--text-2)]">
          {variant.deliverables.map((d) => (
            <li key={d.name}>
              <b className="text-[var(--text)]">{d.name}</b> ({d.formats})
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[13px] text-[var(--text-3)]">
          «Уч№» — замени на свой номер участника (на тренировке — любой,
          например 01).
        </p>
      </section>

      <section className="mb-6">
        <h2 className="mb-3 text-[18px]">За что дают баллы</h2>
        <CriteriaPreview tasks={tasks} />
      </section>

      <div className="flex flex-wrap items-center gap-3">
        {running ? (
          <Button asChild size="lg">
            <Link href={`/poligon/attempt/${running.id}`}>
              Продолжить попытку →
            </Link>
          </Button>
        ) : isBPractice(variant.id) ? (
          <BPracticeStart variantId={variant.id} />
        ) : missing && championship ? (
          <p className="text-[var(--warning-ink)]">Сначала наставник должен прикрепить исходный файл. Таймер пока не запускается.</p>
        ) : (
          <StartAttemptButton
            moduleCode={mod.code}
            variantId={variant.id}
            championship={championship}
            minutesLabel={fmtMinutes(variant.minutes)}
          />
        )}
      </div>
    </div>
  );
}
