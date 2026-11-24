import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/ui/page-header";
import { AdminPenaltiesClient } from "@/components/AdminPenaltiesClient";
import { getActiveSeries } from "@/lib/match-series";

export const metadata = { title: "Штрафы · Админка" };

export default async function AdminPenaltiesPage() {
  const [penalties, students, activeSeries] = await Promise.all([
    prisma.penalty.findMany({
      include: { target: true, admin: true, series: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.findMany({ where: { role: "STUDENT" }, orderBy: { firstName: "asc" } }),
    getActiveSeries(),
  ]);

  return (
    <div>
      <PageHeader eyebrow="Панель тренера" title="Штрафы и бонусы" description="Ручная корректировка очков с указанием причины." />
      <AdminPenaltiesClient penalties={penalties} students={students} activeSeries={activeSeries ? { id: activeSeries.id, name: activeSeries.name } : null} />
    </div>
  );
}
