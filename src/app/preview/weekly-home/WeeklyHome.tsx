import Link from "next/link";
import { MotionChip } from "@/components/fx/MotionChip";
import { TopPlayerCard, type TopPlayer } from "@/components/TopPlayerCard";
import { WeeklyGameLeaders } from "@/components/home/WeeklyGameLeaders";
import { LastMatchCard } from "./LastMatchCard";

export function WeeklyHome({ top3, seasonTitle, lastMatch, weeklyGames }: {
  top3: TopPlayer[];
  seasonTitle: string;
  lastMatch: React.ComponentProps<typeof LastMatchCard>;
  weeklyGames: React.ComponentProps<typeof WeeklyGameLeaders>["week"];
}) {
  return (
    <div className="space-y-10 min-[720px]:space-y-14">
      {/* Подиум */}
      <section aria-labelledby="top-title">
        <div className="mb-6 text-center min-[720px]:mb-10">
          {seasonTitle && <p className="eyebrow mb-2">{seasonTitle} · очки сезона</p>}
          <h1 id="top-title" className="min-[720px]:text-[44px] min-[720px]:leading-[50px] min-[720px]:tracking-[-0.02em]">
            Топ игроков
          </h1>
        </div>

        {top3.length === 0 ? (
          <p className="surface-card px-4 py-10 text-center text-sm text-[var(--text-2)]">
            Игроки появятся здесь, как только добавятся ученики.
          </p>
        ) : (
          <div className="flex items-end justify-center gap-2.5 min-[400px]:gap-3.5 min-[720px]:gap-10 xl:gap-14">
            <div className="pb-1.5 min-[720px]:pb-2">
              <TopPlayerCard player={top3[1]} rank={2} viewer={null} href="/preview?view=stats" />
            </div>
            <div className="pb-5 min-[720px]:pb-10">
              <TopPlayerCard player={top3[0]} rank={1} viewer={null} href="/preview?view=stats" />
            </div>
            <div>
              <TopPlayerCard player={top3[2]} rank={3} viewer={null} href="/preview?view=stats" />
            </div>
          </div>
        )}
        <div className="mt-4 flex justify-center empty:hidden">
          <MotionChip />
        </div>
        {/* На главной — только пьедестал; вся таблица в «Статистике» */}
        {top3.length > 0 && (
          <div className="mt-4 flex justify-center">
            <Link href="/preview?view=stats" className="press inline-flex min-h-10 items-center gap-1 rounded-full px-3 text-[14px] font-medium text-[var(--points)] hover:bg-[var(--points-bg)]">
              Вся таблица очков <span aria-hidden>→</span>
            </Link>
          </div>
        )}
      </section>

      <div className="mx-auto grid max-w-[960px] auto-rows-fr items-stretch gap-4 min-[720px]:grid-cols-2 [&>a]:w-full">
        {lastMatch ? <LastMatchCard {...lastMatch} /> : <p className="surface-card p-5 text-sm text-text-2">Завершённых матчей пока нет.</p>}
        <WeeklyGameLeaders week={weeklyGames} preview />
      </div>
    </div>
  );
}
