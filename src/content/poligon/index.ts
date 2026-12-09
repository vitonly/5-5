/*
 * Все модули полигона по порядку чемпионата.
 * Модули с ready: false показываются как «скоро» — контент для них добавим следующими.
 */
import type { PoligonModule } from "@/lib/poligon/types";
import { MODULE_A } from "./a";
import { MODULE_B } from "./b";
import { MODULE_V } from "./v";
import { MODULE_G } from "./g";
import { MODULE_D } from "./d";

export const POLIGON_MODULES: PoligonModule[] = [MODULE_A, MODULE_B, MODULE_V, MODULE_G, MODULE_D];
