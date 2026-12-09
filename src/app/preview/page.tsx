import { currentGameWeek } from "@/lib/progress-opendota";
import { WeeklyGamesPanel } from "@/components/profile/WeeklyGamesPanel";
import { WeeklyHome } from "./weekly-home/WeeklyHome";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DesktopNav } from "@/components/DesktopNav";
import { HomeOverview } from "@/components/home/HomeOverview";
import { LastMatchCard } from "@/components/home/LastMatchCard";
import { PointsLeaderboard } from "@/components/PointsLeaderboard";
import { PageHeader } from "@/components/ui/page-header";

const samplePlayers = [
  { id: "sample-1", firstName: "Mirage", lastName: null, username: null, photoUrl: "/preview-heroes/invoker.png", finalRating: 74, primaryRole: "MID", wins: 9, losses: 3, totalPoints: 128 },
  { id: "sample-2", firstName: "Northwind", lastName: null, username: null, photoUrl: "/preview-heroes/juggernaut.png", finalRating: 69, primaryRole: "CARRY", wins: 8, losses: 4, totalPoints: 112 },
  { id: "sample-3", firstName: "Kite", lastName: null, username: null, photoUrl: "/preview-heroes/mirana.png", finalRating: 65, primaryRole: null, wins: 7, losses: 5, totalPoints: 97 },
] satisfies React.ComponentProps<typeof HomeOverview>["leaders"];

const sampleActivity = [
  { id: "sample-1", name: "Mirage", solo: 12, party: 5 },
  { id: "sample-2", name: "Northwind", solo: 7, party: 5 },
  { id: "sample-3", name: "Kite", solo: 8, party: 2 },
  { id: "sample-4", name: "Виктор", solo: 6, party: 2 },
  { id: "sample-5", name: "Матвей", solo: 3, party: 2 },
];

const sampleMatch: React.ComponentProps<typeof LastMatchCard> = {
  date: new Date("2026-11-21T11:30:00+03:00"),
  radiantName: "Северный ветер",
  direName: "Невский состав",
  radiantWins: 1,
  direWins: 1,
  mvp: { ...samplePlayers[0], photoUrl: "/preview-players/d3n4ikm.jpg" },
  mvpTeamWon: null,
  cards: [{ game: 1, player: { ...samplePlayers[1], photoUrl: "/preview-players/quiscon.jpg" } }, { game: 2, player: { ...samplePlayers[2], photoUrl: "/preview-players/vadik.png" } }],
  correctPredictors: [samplePlayers[1]],
};

const navigation = [
  { href: "/preview", label: "Главная" },
  { href: "/preview?view=match", label: "5×5" },
  { href: "/preview?view=stats", label: "Очки" },
  { href: "/preview?view=learn", label: "Учёба" },
];

export default async function LocalPreviewPage({ searchParams }: { searchParams: Promise<{ view?: string; id?: string }> }) {
  if (process.env.NODE_ENV !== "development" || process.env.STARTDOTA_LOCAL_PREVIEW !== "1") notFound();
  const { view, id } = await searchParams;
  const week = currentGameWeek();
  const player = sampleActivity.find(row => row.id === id) ?? sampleActivity[0];
  const points = [3, 2, 1, 0].map(offset => ({
    label: new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", timeZone: "Europe/Moscow" })
      .format(new Date(week.start.getTime() - offset * 7 * 86400000)),
    solo: Math.max(0, player.solo - offset), party: Math.max(0, player.party - offset), replays: 3 - offset,
  }));

  return (
    <>
      <header className="border-b border-border bg-surface">
        <div className="page-shell flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
          <div className="flex items-center gap-2 font-display text-sm font-bold">
            <Image src="/brand/start-plus.png" alt="" width={36} height={36} className="h-9 w-9 object-contain" />
            <span>СТАРТ<span className="text-points">+</span></span>
          </div>
          <div className="order-last w-full sm:order-none sm:w-auto">
            <DesktopNav primary={navigation} more={[]} />
          </div>
          <p className="text-right text-xs font-medium text-text-2">Тестовые данные</p>
        </div>
      </header>
      <main className="page-shell py-6 min-[720px]:py-8">
        {view === "profile" ? (
          <div className="max-w-[850px]">
            <PageHeader title={player.name} eyebrow="Профиль игрока" />
            <WeeklyGamesPanel points={points} />
          </div>
        ) : view === "match" ? (
          <>
            <PageHeader title="Матчи 5×5" eyebrow="Осень 2026" />
            <div className="max-w-[850px]"><LastMatchCard {...sampleMatch} href="#match-review" /></div>
            <section id="match-review" className="mt-7 max-w-[850px] scroll-mt-5">
              <h2 className="mb-3 text-lg">Разбор карты</h2>
              <Image src="/replay-shots/2026-10-03/g1-1.jpg" alt="Пример кадра из реплея Dota 2" width={850} height={478} className="h-auto w-full rounded-xl border border-border" />
            </section>
          </>
        ) : view === "stats" ? (
          <>
            <PageHeader title="Таблица очков" eyebrow="Осень 2026" />
            <PointsLeaderboard preview entries={samplePlayers.map((player) => ({ ...player, userId: player.id }))} />
          </>
        ) : view === "learn" ? (
          <>
            <PageHeader title="Учёба" />
            <div className="grid gap-5 sm:grid-cols-2">
              <section id="homework" className="surface-card scroll-mt-5 p-5">
                <h2 className="mb-3 text-lg">Домашнее задание</h2>
                <p className="font-semibold">Разбор первых десяти минут</p>
                <p className="mt-2 text-sm text-text-2">Отметь две ошибки на линии и запиши, как сыграешь этот отрезок в следующем матче.</p>
              </section>
              <section className="surface-card p-5">
                <h2 className="mb-3 text-lg">Материалы</h2>
                <Link href="/preview?view=match#match-review" className="inline-flex min-h-11 items-center font-semibold text-points-ink underline-offset-4 hover:underline">Пример разбора карты →</Link>
              </section>
            </div>
          </>
        ) : (
          <WeeklyHome
            weeklyGames={{ label: week.label, players: sampleActivity.map(row => ({ ...row, games: row.solo + row.party })) }}
            seasonTitle="Осень 2026"
            top3={samplePlayers}
            lastMatch={sampleMatch}
          />
        )}
      </main>
    </>
  );
}
