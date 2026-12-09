// Read-only replay audit. Run with DATABASE_URL, PARSER_URL and a directory of .dem files.
// --manifest prints the five selected cards for an offline run using --from <manifest.json>.
import { PrismaClient } from "@prisma/client";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createReadStream } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { cardMvpLeaders, rankCardMvp, type MvpInput } from "../src/lib/card-mvp";
import { assignmentsForGame } from "../src/lib/match-score";

type Card = { date: string; game: number; matchId: string | null; storedMatchId?: string;
  voteLeaders: { id: string; name: string; votes: number }[];
  storedGpm: { accountId: number; gpm: number }[];
  roster: { id: string; name: string; accountId: number | null; position: number | null }[] };

async function selectCards(): Promise<Card[]> {
  const db = new PrismaClient();
  try {
    const games = await db.matchGame.findMany({
      where: { session: { replays: { some: {} } } },
      orderBy: [{ session: { date: "desc" } }, { gameNumber: "desc" }, { id: "asc" }],
      include: { session: { include: {
        replays: { select: { gameNumber: true, dotaMatchId: true, data: true } },
        mvpVotes: { select: { nomineeId: true, nominee: { select: { firstName: true, username: true } } } },
      } },
        participants: { include: { user: { select: { firstName: true, username: true, profile: { select: { steamAccountId: true } } } } } } },
    });
    return games.flatMap(g => {
      const s = g.session;
      const replay = s.replays.find(r => r.gameNumber === g.gameNumber);
      if (!replay) return [];
      const stored = replay.data as { source?: string; players?: { accountId: number | null; gpm?: number | null }[] };
      if (stored?.source === "screenshot") return [];
      const counts = new Map<string, Card["voteLeaders"][number]>();
      for (const { nomineeId, nominee } of s.mvpVotes) {
        const entry = counts.get(nomineeId) ?? {
          id: nomineeId, name: [nominee.firstName, nominee.username].filter(Boolean).join(" "), votes: 0,
        };
        entry.votes++;
        counts.set(nomineeId, entry);
      }
      const maxVotes = Math.max(0, ...[...counts.values()].map(entry => entry.votes));
      const roles = assignmentsForGame(s, g.gameNumber);
      return [{ date: s.date.toISOString(), game: g.gameNumber,
        matchId: replay.dotaMatchId,
        voteLeaders: [...counts.values()].filter(entry => entry.votes === maxVotes),
        storedGpm: (stored?.players ?? []).flatMap(p => p.accountId != null && p.gpm != null
          ? [{ accountId: p.accountId, gpm: p.gpm }] : []),
        roster: g.participants.map(p => ({ id: p.userId, name: [p.user.firstName,p.user.username].filter(Boolean).join(" "),
          accountId: p.user.profile?.steamAccountId ?? null, position: roles[p.userId]?.position ?? null })) }];
    }).slice(0, 5);
  } finally { await db.$disconnect(); }
}

async function parseReplay(file: string) {
  if (process.env.PARSER_JAR) {
    const result = await promisify(execFile)(process.env.JAVA_BIN || "java",
      ["-Xmx1g", "-jar", process.env.PARSER_JAR, file], { timeout: 300000, maxBuffer: 16*1024*1024 });
    return JSON.parse(result.stdout);
  }
  const res = await fetch(process.env.PARSER_URL!.replace(/\/$/,"") + "/parse", { method:"POST",
    headers: { "Content-Type":"application/octet-stream" }, body:createReadStream(file), duplex:"half",
    signal:AbortSignal.timeout(280000) } as unknown as RequestInit);
  if (!res.ok) throw new Error(`Парсер вернул HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--replay") {
    const parsed = await parseReplay(args[1]);
    if (!parsed.ok || String(parsed.matchId) !== args[2] || !Array.isArray(parsed.players) ||
        parsed.players.length !== 10 || !(parsed.durationSec > 0)) {
      throw new Error("Парсер не подтвердил ID карты, длительность и состав");
    }
    console.log(JSON.stringify({ matchId: parsed.matchId, durationSec: parsed.durationSec,
      players: parsed.players.length, mvpDataComplete: rankCardMvp(parsed.players) !== null,
      mvpDataStatus: parsed.mvpDataStatus, mvpDataIssues: parsed.mvpDataIssues }));
    return;
  }
  const cards: Card[] = args.includes("--from")
    ? JSON.parse(await readFile(args[args.indexOf("--from")+1],"utf8")) : await selectCards();
  if (args.includes("--manifest")) { console.log(JSON.stringify(cards,null,2)); return; }
  const folder = args[0];
  if (!folder || (!process.env.PARSER_URL && !process.env.PARSER_JAR)) throw new Error("Укажите каталог демок первым аргументом и PARSER_URL или PARSER_JAR");
  const files = await readdir(folder);
  const demos = new Map<string, string>();
  for (const file of files.sort()) {
    const id = /^([0-9]+)(?:_[0-9]+)?\.dem(?:\.(?:bz2|gz|zst))?$/i.exec(file)?.[1];
    if (id && !demos.has(id)) demos.set(id, file);
  }
  const matchIdWrap = BigInt(2 ** 32);
  let calculated = 0, compared = 0, same = 0, ties = 0, cores = 0, supports = 0;
  for (const card of cards) {
    const legacy = card.matchId && !demos.has(card.matchId) && /^[0-9]+$/.test(card.matchId)
      ? [...demos.keys()].filter(id => BigInt(id) >= matchIdWrap && BigInt(id) % matchIdWrap === BigInt(card.matchId!))
      : [];
    const matchId = legacy.length === 1 ? legacy[0] : card.matchId;
    const base = { date: card.date, game: card.game, matchId,
      storedMatchId: card.storedMatchId ?? (matchId !== card.matchId ? card.matchId : undefined), voteLeaders: card.voteLeaders };
    try {
      const file = matchId && demos.get(matchId);
      if (!file) throw new Error("Исходная демка отсутствует");
      const parsed = await parseReplay(join(folder,file));
      if (!parsed.ok || String(parsed.matchId) !== matchId) throw new Error("Парсер не подтвердил ID карты");
      const ranking = parsed.mvpDataStatus === "complete" ? rankCardMvp(parsed.players as MvpInput[]) : null;
      if (!ranking) {
        console.log(JSON.stringify({ ...base, error: "Неполные данные для расчёта MVP",
          mvpDataStatus: parsed.mvpDataStatus, mvpDataIssues: parsed.mvpDataIssues }));
        continue;
      }
      const byAccount = new Map(card.roster.map(p => [p.accountId,p]));
      if (card.roster.length !== 10 || !ranking.every(p => byAccount.has(p.accountId))) throw new Error("Состав не совпал по Steam ID");
      const voteResults = card.voteLeaders.map(voterChoice => {
        const player = ranking.find(row => byAccount.get(row.accountId)?.id === voterChoice.id);
        const rank = player ? 1 + ranking.filter(row => row.score > player.score ||
          (row.score === player.score && row.values.participation > player.values.participation)).length : null;
        return { ...voterChoice, rank, score: player?.score ?? null, contributions: player?.contributions ?? null };
      });
      const leaders = cardMvpLeaders(ranking);
      const storedGpm = new Map(card.storedGpm?.map(p => [p.accountId, p.gpm]));
      const gpm = (parsed.players as { accountId: number; heroUnit?: string; totalGold?: number }[])
        .map(p => ({ hero: p.heroUnit, totalGold: p.totalGold, stored: storedGpm.get(p.accountId) ?? null,
          recalculated: p.totalGold != null && parsed.durationSec > 0
            ? Math.round(p.totalGold * 60 / parsed.durationSec) : null }));
      calculated++;
      if (leaders.length > 1) {
        ties++;
        console.log(JSON.stringify({ ...base, formulaMvp: null, decision: "Нужен выбор тренера",
          voteResults, durationSec: parsed.durationSec, gpm,
          candidates: leaders.map(row => ({ player: byAccount.get(row.accountId)!.name,
            position: byAccount.get(row.accountId)!.position, ...row })) }));
        continue;
      }
      const winner = byAccount.get(leaders[0].accountId)!;
      const match = voteResults.length === 1 && voteResults[0].rank !== null
        ? winner.id === voteResults[0].id : null;
      if (match !== null) compared++;
      if (match) same++;
      if (winner.position !== null && winner.position >= 1 && winner.position <= 3) cores++;
      if (winner.position === 4 || winner.position === 5) supports++;
      console.log(JSON.stringify({ ...base, formulaMvp:winner.name, position:winner.position, score:ranking[0].score,
        same:match, voteResults, durationSec: parsed.durationSec, gpm, contributions:leaders[0].contributions,
        top3:ranking.slice(0,3).map(p => ({ player:byAccount.get(p.accountId)!.name,
          position:byAccount.get(p.accountId)!.position, ...p })) }));
    } catch (error) { console.log(JSON.stringify({ ...base, error:String(error) })); }
  }
  console.log(JSON.stringify({ selected:cards.length, calculated, compared, same, ties, cores, supports }));
  if (calculated !== 5) process.exitCode = 1;
}
main().catch(e => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode=1; });

