import { notFound } from "next/navigation";
import { CardSkinCollection } from "@/components/profile/CardSkinCollection";

export default async function ProfileSkinsPreview({ searchParams }: {
  searchParams: Promise<{ collection?: string }>;
}) {
  if (process.env.NODE_ENV !== "development" || process.env.STARTDOTA_LOCAL_PREVIEW !== "1") notFound();
  const { collection } = await searchParams;
  return (
    <main className="page-shell space-y-4 py-6">
      <p className="text-sm text-[var(--text-2)]">Локальный предпросмотр · тестовый профиль</p>
      <CardSkinCollection
        unlocked={collection === "all" ? ["academy", "golden-mvp", "neon-streak"] : ["academy", "golden-mvp"]}
        selected="classic"
        progress={{ "neon-streak": { value: 19, need: 30 } }}
        demo
        card={{
          user: { firstName: "Mirage" },
          profile: { seasonCoefficient: 1, finalRating: 39, wins: 8, losses: 4, totalPoints: 12 },
          size: 188,
        }}
      />
    </main>
  );
}
