import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { POINT_VALUES, ROLE_WIN_BONUS } from "@/lib/points";
import { HALL_POINTS } from "@/lib/hall-of-fame";
import { TIER_POINTS } from "@/lib/achievements";
import { MIN_ASPECT_PEER_VOTES, SKILL_ASPECTS } from "@/lib/rating-aspects";
import { WEEKLY_ACTIVITY as weekly } from "@/lib/weekly-activity-rules";

export const metadata = { title: "Правила" };

/*
 * Правила платформы. Цифры очков берутся прямо из кода (points.ts, hall-of-fame.ts, achievements.ts),
 * поэтому при изменении начислений текст обновится сам. Формулировки — черновик, тренер проверяет.
 */

const fmt = (n: number) => (n > 0 ? `+${String(n).replace(".", ",")}` : String(n).replace(".", ",").replace("-", "−"));

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="surface-card scroll-mt-24 space-y-3 p-5 min-[720px]:p-6">
      <h2 className="text-[18px] min-[720px]:text-[20px]">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-[var(--text-2)]">{children}</div>
    </section>
  );
}

function PointsTable({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-soft)]">
      {rows.map(([what, pts]) => (
        <div key={what} className="flex items-baseline justify-between gap-4 px-3.5 py-2.5">
          <dt className="min-w-0 text-[var(--text)]">{what}</dt>
          <dd className={`shrink-0 font-mono-num font-semibold ${pts.startsWith("−") ? "text-[var(--danger)]" : "text-[var(--points)]"}`}>
            {pts}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const TOC = [
  ["match", "Субботние 5v5"],
  ["strength", "Сила и голосование"],
  ["points", "Очки"],
  ["weekly-activity", "Еженедельные очки"],
  ["seasons", "Сезоны и призы"],
  ["privacy", "Личные данные"],
] as const;

export default function RulesPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="СТАРТ+" title="Правила" description="Как проходят 5v5, как считается сила игрока и за что начисляются очки." />

      <nav aria-label="Разделы правил" className="mb-6 flex flex-wrap gap-1.5">
        {TOC.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="press inline-flex h-9 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[13px] font-medium text-[var(--text-2)] hover:bg-[var(--control)]"
          >
            {label}
          </a>
        ))}
      </nav>

      <div className="space-y-5">
        <Section id="match" title="Субботние 5v5">
          <p>
            <b className="text-[var(--text)]">Запись.</b> В Telegram приходит приглашение — жми «Я играю». Мест 10; если передумал, нажми «Не играю», чтобы
            место досталось другому.
          </p>
          <p>
            <b className="text-[var(--text)]">Составы.</b> Тренер делит игроков на две команды так, чтобы суммарная сила была примерно равной, и
            раздаёт позиции с учётом ваших ролей. В день обычно две игры, составы на вторую могут меняться.
          </p>
          <p>
            <b className="text-[var(--text)]">Прогнозы.</b> Когда составы утверждены, открываются прогнозы — на сайте и в боте. Голосовать можно до
            старта сессии. Прогноз засчитывается, только если угаданы победители всех игр дня.
          </p>
          <h3 className="pt-1 text-[15px] font-semibold text-[var(--text)]">MVP карты</h3>
          <p>
            После загрузки демки сайт сравнивает всех десятерых игроков обеих команд. Лучший результат по каждому показателю получает
            весь его вес. Остальные получают пропорциональную долю. Например, половина от лучшего урона по героям даёт 10 из 20 баллов.
          </p>
          <PointsTable
            rows={[
              ["Урон по героям", "20"],
              ["Урон по строениям", "10"],
              ["KDA · убийства и ассисты, делённые на число смертей (минимум 1)", "20"],
              ["Участие · убийства и ассисты как доля от убийств команды", "10"],
              ["Лечение других союзных героев", "10"],
              ["Полезный контроль · секунды стана, рута или хекса, если враг погиб во время эффекта или в течение 5 секунд после него", "10"],
              ["Обзор · время жизни своих Observer Ward и оставшееся время снятых вражеских Observer Ward", "10"],
              ["Сейвы · лечение или защита союзника с запасом ниже 25% HP, который получил вражеский урон за последние 3 секунды и прожил ещё 5 секунд", "10"],
            ]}
          />
          <p>
            Подтверждённый ноль, например за лечение, даёт 0 за этот показатель. Остальные показатели считаются как обычно.
            Если демка не позволяет установить обязательный показатель, автоматический MVP остаётся неназначенным.
          </p>
          <p>
            При равной сумме выигрывает игрок с большим участием в убийствах команды. При полном равенстве тренер выбирает из лидеров.
            За MVP начисляется {fmt(POINT_VALUES.MVP_DAY)} очка за карту.
          </p>
          <p>
            <b className="text-[var(--text)]">Записи игр.</b> После игры тренер загружает демку — по ней считаются статистика, рекорды Зала славы и
            ачивки.
          </p>
        </Section>

        <Section id="strength" title="Сила игрока и голосование">
          <p>Сила — число от 1 до 100. По ней собираются равные команды. Складывается из трёх частей:</p>
          <PointsTable
            rows={[
              ["Медаль в Dota (от Рекрута до Титана)", "1…65"],
              ["Оценка навыков: тренер 50% + ученики 50%", "0…30"],
              ["Устойчивость к тильту", "−5…+5"],
            ]}
          />
          <p>
            В новом формате участники выбранной группы оценивают друг друга по шкале от 1 до 5. Единица даёт ноль баллов силы, пятёрка даёт максимум за навык,
            промежуточные оценки прибавляют баллы пропорционально. Если ты не видел игрока в этой роли, выбери «Не могу оценить».
            Отдельно отметь, подвержен ли он тильту.
          </p>
          <PointsTable rows={SKILL_ASPECTS.map(({ label, weight }) => [label, `до ${weight}`])} />
          <p>
            По каждому навыку берём медиану оценок учеников, если есть хотя бы {MIN_ASPECT_PEER_VOTES} оценки. Если есть оценка тренера
            и медиана учеников, они имеют равный вес. Если есть только одна из этих оценок, используем её. Пропуски не входят в расчёт.
            Если оценок для навыка недостаточно, он не добавляет баллы. Сумму за навыки округляем один раз.
          </p>
          <p>Новая сила применяется после закрытия голосования. Для сезонов со старым форматом действует шкала от 0 до 100.</p>
          <p>Заполни бюллетень за каждого участника группы. До этого на сайте будет напоминание. Ученику вне группы для записи
            на обычные сезонные 5×5 нужна личная оценка тренера. Она применяется сразу.</p>
          <p>Если тренер состоит в группе сезона, ученики могут оценить и его. Для нового участника тренер может открыть отдельное
            голосование. После закрытия основного голосования ребята увидят в форме только новых игроков с открытой оценкой.</p>
          <p>
            Тильт: «не подвержен» немного снижает силу, «подвержен» — повышает. Это не наказание: так в одну команду не собираются
            одни тильтующие.
          </p>
        </Section>

        <Section id="points" title="Очки">
          <p>Очки идут в таблицу сезона. Смотреть их можно в «Статистике», историю начислений — в своём профиле.</p>
          <h3 className="pt-1 text-[15px] font-semibold text-[var(--text)]">5v5</h3>
          <PointsTable
            rows={[
              ["Победа", fmt(POINT_VALUES.MATCH_WIN)],
              ["Вторая победа подряд в тот же день", fmt(POINT_VALUES.MATCH_WIN_STREAK)],
              ["Ничья", fmt(POINT_VALUES.MATCH_DRAW)],
              ["MVP каждой карты", fmt(POINT_VALUES.MVP_DAY)],
            ]}
          />
          <p>
            За две карты можно получить две награды MVP. В «Играх по сертификатам» эти очки идут в отдельный зачёт.
            Новые карты оцениваются по демкам. Исторические результаты голосований сохраняются.
          </p>
          <p>
            <b className="text-[var(--text)]">Победа слабее соперника</b> (средняя сила команды ниже на 15 / 25 / 35%) — первая победа дня
            умножается на 1,1 / 1,2 / 1,3.
          </p>
          <p>
            <b className="text-[var(--text)]">Победа не на основной роли</b> добавляет к победе: вторая роль {fmt(ROLE_WIN_BONUS.SECOND)}, третья{" "}
            {fmt(ROLE_WIN_BONUS.THIRD)}, не своя роль {fmt(ROLE_WIN_BONUS.OFF)}.
          </p>

          <h3 className="pt-1 text-[15px] font-semibold text-[var(--text)]">Учёба</h3>
          <PointsTable
            rows={[
              ["Домашка сдана", fmt(POINT_VALUES.HOMEWORK_DONE)],
              ["Домашка на «отлично»", fmt(POINT_VALUES.HOMEWORK_EXCELLENT)],
              ["Домашка не сдана к сроку", fmt(POINT_VALUES.HOMEWORK_OVERDUE)],
              ["Посещение занятия", fmt(POINT_VALUES.LESSON_ATTEND)],
            ]}
          />

          <h3 className="pt-1 text-[15px] font-semibold text-[var(--text)]">Ачивки и Зал славы</h3>
          <PointsTable
            rows={[
              ["Ачивка — бронза", TIER_POINTS[1] ? fmt(TIER_POINTS[1]) : "0"],
              ["Ачивка — серебро", fmt(TIER_POINTS[2])],
              ["Ачивка — золото", fmt(TIER_POINTS[3])],
              ["Рекорд сезона в Зале славы (пока держится)", fmt(HALL_POINTS)],
              ["Антирекорд сезона (пока его не превзойдут)", fmt(-HALL_POINTS)],
            ]}
          />
          <p>Если рекорд побили, очки переходят к новому рекордсмену. Тренер может начислить бонус или штраф вручную — с причиной.</p>
        </Section>

        <Section id="weekly-activity" title="Еженедельные очки">
          <p>С зимнего сезона 2026/27 каждую неделю с понедельника по воскресенье считаем по Москве.
            В понедельник в 00:15 сайт прибавляет или снимает сезонные очки за прошедшую неделю.
            Если OpenDota временно недоступна, сайт повторит проверку через час. Начисления видны в истории очков профиля.</p>
          <PointsTable rows={[
            ["День с хотя бы одной рейтинговой игрой", fmt(weekly.activeDay)],
            ["День без рейтинговых игр при доступной истории", fmt(weekly.inactiveDay)],
            [`От ${weekly.minimumGames} рейтинговых игр за неделю`, fmt(weekly.metMinimum)],
            [`Меньше ${weekly.minimumGames} рейтинговых игр за неделю`, fmt(weekly.missedMinimum)],
            [`От ${weekly.soloGames} подтверждённых соло-игр`, fmt(weekly.soloBonus)],
            [`От ${weekly.partyGames} подтверждённых игр в пати`, fmt(weekly.partyBonus)],
            [`От ${weekly.reviews} принятых разборов реплеев`, fmt(weekly.reviewBonus)],
          ]} />
          <p>Очки складываются. Игры берём из OpenDota по времени старта матча. Если размер группы неизвестен, рейтинговая игра
            засчитывается в общее число. При недоступной истории штрафов за игры нет. За неполную неделю начисляются только плюсы.</p>
          <p>Отправь отдельный разбор на каждый матч через «Мой прогресс». Укажи ссылку или ID матча и напиши вывод.
            Тренер проверяет разбор, а бонус начисляется один раз за неделю отправки.</p>
        </Section>

        <Section id="seasons" title="Сезоны и призы">
          <p>
            Очки считаются по сезонам. Топ-3 в конце сезона получают призы. Когда сезон закрывается, текущий счёт обнуляется, а итоговая
            таблица остаётся в архиве. Сумма по всем сезонам показана в колонке «За всё время».
          </p>
          <p>
            <Link href="/stats" className="font-medium text-[var(--points)] underline underline-offset-2">
              Таблица очков →
            </Link>
          </p>
        </Section>

        <Section id="privacy" title="Личные данные">
          <p>
            Согласие на обработку данных запрашивается при входе. Подробности — в{" "}
            <Link href="/privacy" className="font-medium text-[var(--points)] underline underline-offset-2">
              политике конфиденциальности
            </Link>
            .
          </p>
        </Section>
      </div>
    </div>
  );
}
