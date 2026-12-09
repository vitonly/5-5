/*
 * Тренер: практика модуля В на настоящем ПК — пульт и история.
 */
import Link from "next/link";
import { prisma } from "@/lib/db";
import { fullName } from "@/lib/poligon/server";
import { PageHeader } from "@/components/ui/page-header";
import { VPracticeConsole } from "@/components/poligon/VPracticeConsole";
import { PcRunList } from "@/components/poligon/PcRunList";

export const metadata = { title: "Практика на ПК — тренер" };
export const dynamic = "force-dynamic";

export default async function PcPage() {
  const [students, runs] = await Promise.all([
    prisma.user.findMany({ where: { poligonAccess: true, role: "STUDENT" }, select: { id: true, firstName: true, lastName: true }, orderBy: { firstName: "asc" } }),
    prisma.poligonPcRun.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const names = Object.fromEntries(students.map((s) => [s.id, fullName(s)]));
  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader
        eyebrow={
          <Link href="/admin/poligon" className="hover:underline">
            ← Профессионалы
          </Link>
        }
        title="Практика на ПК · модуль В"
        description="Выбери ученика и совместимое оборудование. Подтверди симптом перед стартом диагностики. Отмечай причину, восстановление и проверку отдельно."
      />
      <div className="mb-5 flex flex-wrap gap-3">
        <Link href="/admin/poligon/pc/quick" className="surface-card px-4 py-3 font-medium underline">Быстрая тренировка с поломками</Link>
        <Link href="/admin/poligon/pc/quick#checklist" className="surface-card px-4 py-3 font-medium underline">Чек-листы диагностики</Link>
      </div>
      <section className="mb-8">
        <VPracticeConsole students={students.map(s => ({ id: s.id, name: fullName(s) }))} />
      </section>
      <h2 className="mb-3 text-[18px]">Архив прежних попыток на ПК</h2>
      <PcRunList runs={runs} names={names} />
    </div>
  );
}
