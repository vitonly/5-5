"use client";

import * as Tabs from "@radix-ui/react-tabs";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef } from "react";
import { SlidingPill } from "@/components/fx/SlidingPill";

export type ProfileTab = { id: string; label: string; content: React.ReactNode };

function resolveTab(tabs: ProfileTab[], raw: string | null | undefined) {
  return tabs.find((t) => t.id === raw)?.id ?? tabs[0]?.id ?? "";
}

function ProfileTabsInner({ tabs, initial }: { tabs: ProfileTab[]; initial?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const value = resolveTab(tabs, searchParams.get("tab") ?? initial);

  const root = useRef<HTMLDivElement>(null);

  function onChange(v: string) {
    // Новая вкладка может быть короче. Чтобы страница не прыгала вверх и вкладки не уезжали из-под пальца,
    // оставляем блоку ровно столько высоты, сколько нужно, чтобы прокрутка осталась на месте
    const el = root.current;
    if (el) {
      const belowScreen = Math.max(
        0,
        document.documentElement.scrollHeight - window.scrollY - window.innerHeight
      );
      el.style.minHeight = `${Math.max(0, el.offsetHeight - belowScreen)}px`;
    }
    const params = new URLSearchParams(searchParams.toString());
    if (v === tabs[0]?.id) params.delete("tab");
    else params.set("tab", v);
    const q = params.toString();
    // router.replace держит Next.js в курсе URL (в отличие от history.replaceState)
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  }

  return (
    <Tabs.Root ref={root} value={value} onValueChange={onChange}>
      <div className="sticky top-[97px] z-30 -mx-4 bg-[var(--bg)]/90 px-4 py-2 backdrop-blur-md min-[720px]:static min-[720px]:mx-0 min-[720px]:bg-transparent min-[720px]:px-0 min-[720px]:py-0 min-[720px]:backdrop-blur-none">
        <Tabs.List
          aria-label="Разделы профиля"
          className="pill-track no-scrollbar flex gap-1 overflow-x-auto rounded-[var(--radius-control)] bg-[var(--control)] p-1 min-[720px]:inline-flex"
        >
          {/* Белая плашка плавно едет под выбранную вкладку */}
          <SlidingPill activeKey={value} />
          {tabs.map((t) => (
            <Tabs.Trigger
              key={t.id}
              value={t.id}
              className="press min-h-[40px] flex-1 whitespace-nowrap rounded-[var(--radius-sm)] px-4 text-sm font-medium text-[var(--text-2)] transition-[background-color,color,box-shadow] duration-[200ms] hover:text-[var(--text)] data-[state=active]:bg-[var(--surface)] data-[state=active]:text-[var(--text)] data-[state=active]:shadow-[var(--shadow-xs)] min-[720px]:flex-none"
            >
              {t.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </div>
      {tabs.map((t) => (
        <Tabs.Content key={t.id} value={t.id} className="rise-in mt-5 space-y-6 focus-visible:outline-none">
          {t.content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}

/** Вкладки профиля: сегментный переключатель, липнет под шапкой; вкладка пишется в ?tab=. */
export function ProfileTabs({ tabs, initial }: { tabs: ProfileTab[]; initial?: string }) {
  const fallbackId = resolveTab(tabs, initial);
  return (
    <Suspense
      fallback={
        <div className="sticky top-[97px] z-30 -mx-4 bg-[var(--bg)]/90 px-4 py-2 min-[720px]:static min-[720px]:mx-0 min-[720px]:bg-transparent min-[720px]:px-0 min-[720px]:py-0">
          <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-[var(--radius-control)] bg-[var(--control)] p-1 min-[720px]:inline-flex">
            {tabs.map((t) => (
              <div
                key={t.id}
                className={`min-h-[40px] flex-1 whitespace-nowrap rounded-[var(--radius-sm)] px-4 text-sm font-medium leading-[40px] min-[720px]:flex-none ${
                  t.id === fallbackId
                    ? "bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-xs)]"
                    : "text-[var(--text-2)]"
                }`}
              >
                {t.label}
              </div>
            ))}
          </div>
        </div>
      }
    >
      <ProfileTabsInner tabs={tabs} initial={initial} />
    </Suspense>
  );
}
