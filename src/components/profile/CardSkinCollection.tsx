"use client";

import { useState, useTransition, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { PlayerCard } from "@/components/PlayerCard";
import { CARD_SKINS, CLASSIC_SKIN, canSelectCardSkin } from "@/lib/card-skins";
import styles from "./CardSkinCollection.module.css";

export function CardSkinCollection({ unlocked, selected, progress, card, demo = false }: {
  unlocked: string[];
  selected: string;
  progress: Record<string, { value: number; need: number }>;
  card: ComponentProps<typeof PlayerCard>;
  demo?: boolean;
}) {
  const router = useRouter();
  const [inspected, setInspected] = useState<string | null>(null);
  const [demoSkin, setDemoSkin] = useState(selected);
  const [pending, setPending] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const [message, setMessage] = useState("");
  const current = demo ? demoSkin : selected;
  const active = canSelectCardSkin(current, unlocked) ? current : CLASSIC_SKIN;
  const shown = CARD_SKINS.find(({ id }) => id === (inspected ?? active)) ?? CARD_SKINS[0];
  const available = canSelectCardSkin(shown.id, unlocked);
  const equipped = shown.id === active;
  const goal = progress[shown.id];
  const completed = goal ? Math.min(goal.value, goal.need) : 0;
  const busy = pending !== null || refreshing;

  async function selectSkin(skinId: string) {
    if (demo) {
      setDemoSkin(skinId);
      return;
    }
    setPending(skinId);
    setMessage("");
    try {
      const response = await fetch("/api/profile/card-skin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skinId }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setMessage(body?.error || "Не удалось применить скин. Попробуйте ещё раз.");
        return;
      }
      startRefresh(() => router.refresh());
      setMessage("Скин применён");
    } catch {
      setMessage("Не удалось применить скин. Попробуйте ещё раз.");
    } finally {
      setPending(null);
    }
  }

  return (
    <section className={styles.collection} aria-labelledby="card-skins-heading" data-skin={shown.id}>
      <header className={styles.heading}>
        <h2 id="card-skins-heading">Коллекция скинов</h2>
        <span>Открыто {CARD_SKINS.filter(({ id }) => canSelectCardSkin(id, unlocked)).length} из {CARD_SKINS.length}</span>
      </header>
      <div className={styles.showcase}>
        <div className={styles.stage}>
          <div key={shown.id} className={styles.light} aria-hidden="true" />
          <div className={styles.card}>
            <PlayerCard {...card} profile={{ ...card.profile, selectedCardSkin: shown.id }} />
          </div>
        </div>
        <div className={styles.details}>
          <p className={styles.status}>{equipped ? "На карточке" : available ? "В коллекции" : "Награда за ачивку"}</p>
          <h3>{shown.name}</h3>
          <p className={styles.description}>{shown.reward?.description ?? "Доступна сразу"}</p>
          {!available && goal && (
            <div className={styles.progress}>
              <progress aria-label="Прогресс открытия скина" value={completed} max={goal.need} />
              <span>{completed} из {goal.need}</span>
            </div>
          )}
          {available && !equipped && (
            <button className={styles.apply} type="button" disabled={busy} onClick={() => void selectSkin(shown.id)}>
              {pending === shown.id ? "Применяем…" : "Применить скин"}
            </button>
          )}
        </div>
      </div>
      <ul className={styles.skins} aria-label="Скины для предпросмотра">
        {CARD_SKINS.map((skin) => {
          return (
            <li key={skin.id}>
              <button type="button" className={styles.skin} data-skin={skin.id}
                aria-pressed={shown.id === skin.id} onClick={() => setInspected(skin.id)}>
                <span aria-hidden="true" className={styles.swatch} />
                <span>{skin.name}</span>
                <small>{skin.id === active ? "На карточке" : canSelectCardSkin(skin.id, unlocked) ? "Открыт" : "Закрыт"}</small>
              </button>
            </li>
          );
        })}
      </ul>
      {message && <p role="status" className={styles.message}>{message}</p>}
    </section>
  );
}
