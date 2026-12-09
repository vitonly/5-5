import { WeeklyGameLeaders } from "./WeeklyGameLeaders";
import Link from "next/link";
import { ArrowRight, BookOpen, ClipboardList, Swords } from "lucide-react";
import { TopPlayerCard } from "@/components/TopPlayerCard";
import styles from "./HomeOverview.module.css";
import { HomeLiveStreams } from "@/components/HomeLiveStreams";
import { VideoCard } from "@/components/VideoCard";
import { SectionHeader } from "@/components/home/SectionHeader";
import { LastMatchCard } from "@/components/home/LastMatchCard";
import type { LearningMaterial, PlayerProfile, User } from "@prisma/client";

type Leader = Pick<User, "id" | "firstName" | "lastName" | "username" | "photoUrl"> &
  Pick<PlayerProfile, "finalRating" | "primaryRole" | "wins" | "losses"> & { totalPoints: number };

export function HomeOverview({
  viewer,
  seasonTitle,
  weeklyGames,
  leaders,
  lastMatch,
  latestVideos,
  materialByLogin,
  preview = false,
}: {
  viewer: Pick<User, "id" | "role"> | null;
  weeklyGames: React.ComponentProps<typeof WeeklyGameLeaders>["week"];
  seasonTitle: string | null;
  leaders: Leader[];
  lastMatch: React.ComponentProps<typeof LastMatchCard> | null;
  latestVideos: Pick<LearningMaterial, "id" | "title" | "url" | "description">[];
  materialByLogin: React.ComponentProps<typeof HomeLiveStreams>["materialByLogin"];
  preview?: boolean;
}) {
  const statsHref = preview ? "/preview?view=stats" : "/stats";
  const matchHref = preview ? "/preview?view=match" : "/match";
  const materialsHref = preview ? "/preview?view=learn" : "/materials";
  const homeworkHref = preview ? "/preview?view=learn#homework" : "/homework";

  return (
    <div className={`${styles.overview} space-y-7 min-[720px]:space-y-8`}>
      <section className={styles.podium} aria-labelledby="season-leaders">
        <header className={styles.intro}>
          <div>
            {seasonTitle && <p className="mb-1 text-[13px] font-medium text-[#c4d3ef]">{seasonTitle}</p>}
            <h1 id="season-leaders" className={styles.title}>Рейтинг игроков</h1>
          </div>
          <Link href={statsHref} className={styles.statsLink}>
            Все очки <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </header>

        {leaders.length ? (
          <div className={styles.cards}>
            <div>
              <TopPlayerCard player={leaders[1]} rank={2} viewer={viewer} href={preview && leaders[1] ? `/preview?view=profile&id=${leaders[1].id}` : undefined} />
            </div>
            <div className="pb-2 min-[720px]:pb-3">
              <TopPlayerCard player={leaders[0]} rank={1} viewer={viewer} href={preview && leaders[0] ? `/preview?view=profile&id=${leaders[0].id}` : undefined} />
            </div>
            <div>
              <TopPlayerCard player={leaders[2]} rank={3} viewer={viewer} href={preview && leaders[2] ? `/preview?view=profile&id=${leaders[2].id}` : undefined} />
            </div>
          </div>
        ) : (
          <p className="self-center p-6 text-center text-sm text-text-2">Очки сезона пока никто не набрал.</p>
        )}
      </section>

      <div className="grid auto-rows-fr items-stretch gap-5 min-[720px]:grid-cols-2">
        <>
          {lastMatch ? (
            <LastMatchCard {...lastMatch} href={preview ? matchHref : undefined} />
          ) : (
            <p className="border-y border-border py-5 text-sm text-text-2">Завершённых матчей пока нет.</p>
          )}
        </>
        <WeeklyGameLeaders week={weeklyGames} preview={preview} />
      </div>
        <section aria-labelledby="home-shortcuts">
          <h2 id="home-shortcuts" className="mb-3 text-[17px] leading-snug min-[720px]:text-[20px]">Разделы</h2>
          <div className="divide-y divide-border border-y border-border">
            {[
              { href: matchHref, title: "Матчи 5×5", description: "Расписание, составы и разборы", Icon: Swords },
              { href: homeworkHref, title: "Домашние задания", description: "Работы и обратная связь тренера", Icon: ClipboardList },
              { href: materialsHref, title: "Учебные материалы", description: "Видео и гайды по позициям", Icon: BookOpen },
            ].map(({ href, title, description, Icon }) => (
              <Link key={href} href={href} className="group flex min-h-[66px] items-center gap-3 px-2 py-2.5 hover:bg-surface">
                <Icon size={20} className="shrink-0 text-[#2f52a3]" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-xs text-text-2">{description}</span>
                </span>
                <ArrowRight size={16} className="shrink-0 text-[#2f52a3]" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>

      {/* Медиа */}
      {(Object.keys(materialByLogin).length > 0 || latestVideos.length > 0) && (
        <section className="space-y-10">
          {Object.keys(materialByLogin).length > 0 && <HomeLiveStreams materialByLogin={materialByLogin} />}

          {latestVideos.length > 0 && (
            <div>
              <SectionHeader title="Последние видео" href="/materials" linkLabel="Все материалы" />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {latestVideos.map((v) => (
                  <VideoCard key={v.id} title={v.title} url={v.url} description={v.description} materialId={v.id} />
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
