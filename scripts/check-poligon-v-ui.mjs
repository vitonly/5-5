// Browser regression against synthetic accounts in an isolated test server.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.POLIGON_V_PLAYWRIGHT || "playwright-core");
const origin = new URL(process.env.POLIGON_V_TEST_URL);
assert.equal(origin.hostname, "127.0.0.1");
const cookies = JSON.parse(await readFile(process.env.POLIGON_V_TEST_UI_COOKIES, "utf8"));
const browser = await chromium.launch({ executablePath: process.env.POLIGON_V_CHROMIUM, headless: true });
const viewportOK = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    for (const role of ["student", "coach"]) {
      await context.addCookies([{ name: "dota_session", value: cookies[role].slice("dota_session=".length), url: origin.origin }]);
      const page = await context.newPage();
      if (role === "student") {
        await page.goto(new URL("/poligon/v?tab=test", origin).href);
        await page.getByText("Начать упражнение", { exact: true }).waitFor();
        await page.getByLabel("Упражнение").selectOption("where");
        await page.getByRole("button", { name: "Начать новую попытку" }).click();
        await page.getByRole("heading", { name: "Пути Windows и разъёмы · Проверка знаний" }).waitFor();
        await page.getByRole("radio").first().click();
        await page.locator('input[name="question-0"]:checked').waitFor();
        await page.getByRole("button", { name: "Сдать ответы" }).click();
        await page.getByRole("heading", { name: "Пути Windows и разъёмы · Разбор" }).waitFor();
        await page.getByText("Результаты по критериям").click();
        await page.getByText("Сетевое соединение активно", { exact: false }).waitFor();
      } else {
        await page.goto(new URL("/admin/poligon/pc", origin).href);
        await page.getByText("Новая практика с наставником").waitFor();
        await page.locator("select").filter({ has: page.locator("option", { hasText: "Проверочный ученик" }) })
          .selectOption({ label: "Проверочный ученик" });
        await page.getByLabel("Тестовый Ethernet, локальные права").check();
        await page.getByRole("button", { name: "Начать новую попытку" }).click();
        await page.getByText("Закрытая карточка наставника").waitFor();
        await page.getByLabel("Неисправность воспроизвелась").check();
        await page.getByRole("button", { name: "Начать диагностику" }).click();
        await page.getByRole("button", { name: "Работоспособность восстановлена" }).waitFor();
      }
      assert.ok(await viewportOK(page), `Горизонтальное переполнение: ${role} ${viewport.width}`);
      await page.close();
    }
    await context.close();
    console.log(`Интерфейсы ученика и наставника проверены при ширине ${viewport.width} px.`);
  }
} finally {
  await browser.close();
}
