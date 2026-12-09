import Link from "next/link";
import { notFound } from "next/navigation";
import { getPoligonUser } from "@/lib/poligon/server";
import { canReadVChecklists } from "@/lib/poligon/v-checklist-access";
import { VFaultChecklists } from "@/components/poligon/VFaultChecklists";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Чек-листы диагностики · Модуль В" };
export const dynamic = "force-dynamic";

export default async function VChecklistsPage() {
  const user = await getPoligonUser();
  if (!user || !canReadVChecklists(user)) notFound();
  return <div className="mx-auto max-w-[900px]">
    <PageHeader eyebrow={<Link href="/poligon/v?tab=test" className="hover:underline">← Модуль В</Link>}
      title="Чек-листы диагностики" description="Повтори, как найти причину, исправить поломку и проверить результат." />
    <VFaultChecklists />
  </div>;
}
