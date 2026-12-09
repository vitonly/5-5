package ru.startdota.parser;

import skadistats.clarity.model.CombatLogEntry;
import java.util.*;

/** Per-map MVP inputs. Event times and health samples use the replay game clock. */
final class MvpEvents {
    private static final double OBS_LIFETIME = 360;
    private static final boolean AUDIT_EVENTS = Boolean.getBoolean("startdota.auditEvents");
    private static final Set<String> EVENT_TYPES = Set.of("DAMAGE","HEAL","MODIFIER_ADD","MODIFIER_REMOVE","DEATH","ABILITY","ITEM");
    private static final Set<String> PROTECTION = Set.of(
        "item_force_staff", "item_hurricane_pike", "item_glimmer_cape", "item_wind_waker",
        "item_lotus_orb", "item_pavise", "item_solar_crest", "item_aeon_disk",
        "dazzle_shallow_grave", "oracle_false_promise", "abaddon_aphotic_shield",
        "shadow_demon_disruption", "obsidian_destroyer_astral_imprisonment",
        "tusk_snowball", "pudge_dismember", "omniknight_guardian_angel",
        "winter_wyvern_cold_embrace", "vengefulspirit_nether_swap", "snapfire_gobble_up"
    );
    record Event(double time, String kind, String actor, String target, String effect,
                 int value, int health, boolean disable, double duration, double elapsed) {}
    record Life(int hp, int max) {}
    record Effect(String actor, String target, String name) {}
    record Interval(double start, double end) {}
    record Ward(int owner, int team, double start) {}
    record ClosedWard(Ward ward, double end, int replayTick) {}
    record WardDeath(String actor, double combatTime, int replayTick) {}
    private static final int MAX_WARD_TICK_GAP = 2;
    private static final double WARD_CLOCK_TOLERANCE = 2.0 / 30 + 1e-4;
    private final List<WardDeath> wardDeaths = new ArrayList<>();
    private final List<Event> events = new ArrayList<>();
    final Map<String, NavigableMap<Double,Life>> health = new HashMap<>();
    final Map<Integer,Ward> activeWards = new HashMap<>();
    final List<ClosedWard> closedWards = new ArrayList<>();
    final Map<String,Integer> team = new HashMap<>();
    final Map<String,Integer> slot = new HashMap<>();
    final Map<String,Integer> healing = new HashMap<>(), saves = new HashMap<>();
    final Map<String,Double> control = new HashMap<>();
    final Map<Integer,Double> wardUptime = new HashMap<>();
    final Map<Integer,Double> vision = new HashMap<>();
    final Map<String,Integer> observerDewards = new HashMap<>();
    final Map<String, Integer> issues = new LinkedHashMap<>();

    void recordIssue(String reason) {
        issues.merge(reason, 1, Integer::sum);
    }

    boolean hasCombatEvents() {
        return !events.isEmpty();
    }

    boolean isComplete() {
        return issues.isEmpty();
    }

    String issuesJson() {
        var result = new Main.Json();
        issues.forEach(result::put);
        return result.toString();
    }

    void sample(String unit, double t, int hp, int max) {
        var history = health.computeIfAbsent(unit, k -> new TreeMap<>());
        Life life = new Life(hp, max);
        if (history.isEmpty() || !history.lastEntry().getValue().equals(life)) history.put(t, life);
    }

    void combat(CombatLogEntry e, int replayTick, boolean inGame) {
        String kind = e.getType().name();
        if (!kind.startsWith("DOTA_COMBATLOG_")) return;
        kind = kind.substring("DOTA_COMBATLOG_".length());
        String target = e.getTargetName();
        boolean ward = "npc_dota_observer_wards".equals(target) && kind.equals("DEATH");
        if (ward) {
            if (inGame) {
                String actor = e.getDamageSourceName();
                if (actor == null) actor = e.getAttackerName();
                if (actor != null && !e.isAttackerIllusion()) {
                    wardDeaths.add(new WardDeath(actor, e.getTimestamp(), replayTick));
                }
            }
            return;
        }
        if (!e.isTargetHero() || e.isTargetIllusion()) return;
        if (!EVENT_TYPES.contains(kind)) return;
        String effect = e.getInflictorName();
        boolean disable = e.isRootModifier() || e.getStunDuration() > 0 || (effect != null &&
            (effect.contains("stunned") || effect.contains("sheepstick_debuff") ||
             effect.contains("lion_voodoo") || effect.contains("shadow_shaman_voodoo") || effect.endsWith("_hex")));
        String actor = e.getAttackerName();
        if (e.isAttackerIllusion()) actor = null;
        events.add(new Event(e.getTimestamp(),kind,actor,target,effect,e.getValue(),
            e.hasHealth() ? e.getHealth() : -1, disable, Math.max(e.getStunDuration(), e.getModifierDuration()), e.getModifierElapsedDuration()));
    }

    void finish(double end) {
        events.sort(Comparator.comparingDouble(Event::time));
        Map<String,Double> lastHit = new HashMap<>();
        Map<String, List<Double>> deaths = new HashMap<>();
        Map<Effect,Interval> active = new HashMap<>();
        Map<Effect,List<Interval>> intervals = new HashMap<>();
        Map<Effect,List<Double>> candidates = new HashMap<>();
        for (Event e : events) {
            if (e.time > end) break;
            Integer victim = team.get(e.target), source = team.get(e.actor);
            if (victim == null) continue;
            boolean enemy = source != null && !source.equals(victim);
            boolean ally = source != null && source.equals(victim) && !e.target.equals(e.actor);
            Effect key = new Effect(e.actor,e.target,e.effect);
            switch (e.kind) {
                case "DAMAGE" -> { if (enemy && e.value > 0) lastHit.put(e.target,e.time); }
                case "DEATH" -> {
                    deaths.computeIfAbsent(e.target,k -> new ArrayList<>()).add(e.time);
                    lastHit.remove(e.target);
                    for (Effect k : List.copyOf(active.keySet())) if (k.target.equals(e.target)) close(active,intervals,k,e.time);
                }
                case "MODIFIER_ADD" -> {
                    if (enemy && e.disable) {
                        close(active,intervals,key,e.time);
                        active.put(key,new Interval(e.time,e.duration > 0 ? e.time + e.duration : Double.POSITIVE_INFINITY));
                    }
                }
                case "MODIFIER_REMOVE" -> {
                    if (active.containsKey(key)) close(active,intervals,key,e.time);
                    else {
                        var matches = active.keySet().stream().filter(k -> k.target.equals(e.target) && Objects.equals(k.name,e.effect)).toList();
                        if (matches.size() == 1) {
                            // A purge can name the dispeller instead of the original source.
                            close(active,intervals,matches.get(0),e.time);
                        } else if (enemy && e.disable && e.elapsed > 0 && matches.isEmpty()) {
                            intervals.computeIfAbsent(new Effect(e.actor,e.target,""),k -> new ArrayList<>())
                                .add(new Interval(e.time-e.elapsed,e.time));
                        }
                    }
                }
                default -> { }
            }
            if (!ally) continue;
            boolean heal = e.kind.equals("HEAL") && e.value > 0;
            if (heal) {
                healing.merge(e.actor,e.value,Integer::sum);
                if (AUDIT_EVENTS) System.err.printf(Locale.ROOT, "HEAL %.3f %s %s %d%n", e.time,e.actor,e.target,e.value);
            }
            if (!heal && !protectiveAction(e)) continue;
            double sinceEnemyDamage = e.time - lastHit.getOrDefault(e.target, Double.NEGATIVE_INFINITY);
            if (sinceEnemyDamage > 3) continue;
            var history = health.get(e.target);
            var sample = history == null ? null : history.lowerEntry(e.time);
            if (sample == null) { recordIssue("missing_health_before_save"); continue; }
            int hp = heal && e.health >= 0 ? e.health - e.value : sample.getValue().hp;
            if (hp > 0 && hp * 4 < sample.getValue().max && e.time + 5 <= end) {
                candidates.computeIfAbsent(new Effect(e.actor,e.target,""),k -> new ArrayList<>()).add(e.time);
                if (AUDIT_EVENTS) {
                    System.err.printf(Locale.ROOT, "SAVE_CANDIDATE %.3f %s %s %s %d/%d %.3fs%n",
                        e.time, e.actor, e.target, e.effect, hp, sample.getValue().max, sinceEnemyDamage);
                }
            }
        }
        for (Effect k : List.copyOf(active.keySet())) close(active,intervals,k,end);
        intervals.forEach((pair,list) -> {
            list.sort(Comparator.comparingDouble(Interval::start));
            double countedTo = Double.NEGATIVE_INFINITY;
            for (Interval i : list) {
                if (deaths.getOrDefault(pair.target,List.of()).stream().noneMatch(t -> t >= i.end && t <= i.end + 5)) continue;
                control.merge(pair.actor,Math.max(0,i.end - Math.max(i.start,countedTo)),Double::sum);
                if (AUDIT_EVENTS && i.end > Math.max(i.start, countedTo)) {
                    System.err.printf(Locale.ROOT, "CONTROL %s %s %.3f %.3f%n",
                        pair.actor, pair.target, Math.max(i.start, countedTo), i.end);
                }
                countedTo = Math.max(countedTo,i.end);
            }
        });
        candidates.forEach((pair,times) -> {
            double previous = Double.NEGATIVE_INFINITY;
            for (double t : times) {
                boolean survived = deaths.getOrDefault(pair.target,List.of()).stream().noneMatch(d -> d >= t && d <= t + 5);
                if (survived && t - previous > 5) {
                    saves.merge(pair.actor,1,Integer::sum);
                    if (AUDIT_EVENTS) System.err.printf(Locale.ROOT, "SAVE %.3f %s %s%n", t,pair.actor,pair.target);
                }
                previous = t;
            }
        });
        for (ClosedWard closed : closedWards) {
            Ward w = closed.ward();
            double lived = Math.max(0, Math.min(OBS_LIFETIME, Math.min(closed.end(), end) - w.start()));
            if (w.start() <= end) {
                wardUptime.merge(w.owner(), closed.end() > end && lived < OBS_LIFETIME
                    ? lived + Math.min(5, lived * .05) : lived, Double::sum);
            }
        }
        scoreDewards(end);
        for (Ward w : activeWards.values()) {
            if (w.start() > end) continue;
            double lived = Math.max(0, Math.min(OBS_LIFETIME,end-w.start));
            // Actual uptime plus a small capped bonus for a ward still standing.
            wardUptime.merge(w.owner,lived < OBS_LIFETIME ? lived + Math.min(5,lived * .05) : lived,Double::sum);
        }
    }

    private void scoreDewards(double end) {
        if (Boolean.getBoolean("startdota.auditWards")) {
            for (ClosedWard closed : closedWards) {
                System.err.printf(Locale.ROOT, "WARD_ENTITY %d %d %.3f %.3f %d%n",
                    closed.ward().owner(), closed.ward().team(), closed.ward().start(), closed.end(), closed.replayTick());
            }
            for (WardDeath death : wardDeaths) {
                System.err.printf(Locale.ROOT, "WARD_DEATH %s %.3f %d%n",
                    death.actor(), death.combatTime(), death.replayTick());
            }
        }
        Set<ClosedWard> credited = Collections.newSetFromMap(new IdentityHashMap<>());
        Set<WardDeath> matchedMessages = new HashSet<>();
        List<WardDeath> pending = new ArrayList<>();

        // The combat log and entity updates share the replay tick, not a game-clock timestamp.
        // Claim exact tick matches before considering adjacent packets.
        for (WardDeath death : wardDeaths) {
            if (death.combatTime() > end || !slot.containsKey(death.actor())) continue;
            var matches = wardCandidates(death, credited, 0);
            if (matches.size() == 1) resolveWardDeath(death, matches.get(0), credited, matchedMessages);
            else pending.add(death);
        }
        for (WardDeath death : pending) {
            if (matchedMessages.contains(death)) continue;
            var matches = wardCandidates(death, credited, MAX_WARD_TICK_GAP);
            if (matches.size() == 1) {
                resolveWardDeath(death, matches.get(0), credited, matchedMessages);
            } else {
                recordIssue(matches.isEmpty() ? "missing_destroyed_ward" : "ambiguous_destroyed_ward");
            }
        }
    }

    private List<ClosedWard> wardCandidates(WardDeath death, Set<ClosedWard> credited, int tickGap) {
        int attackerTeam = team.get(death.actor());
        return closedWards.stream()
            .filter(w -> !credited.contains(w))
            .filter(w -> Math.abs(w.replayTick() - death.replayTick()) <= tickGap)
            // Exact ticks can pair natural expiry and friendly denies too.
            .filter(w -> tickGap == 0 || w.ward().team() != attackerTeam || expired(w))
            .toList();
    }

    private static boolean expired(ClosedWard ward) {
        return ward.end() - ward.ward().start() >= OBS_LIFETIME - WARD_CLOCK_TOLERANCE;
    }

    private void resolveWardDeath(WardDeath death, ClosedWard target, Set<ClosedWard> credited,
                             Set<WardDeath> matchedMessages) {
        credited.add(target);
        matchedMessages.add(death);
        if (expired(target) || target.ward().team() == team.get(death.actor())) return;
        double age = Math.max(0, death.combatTime() - target.ward().start());
        vision.merge(slot.get(death.actor()), Math.max(0, OBS_LIFETIME - age), Double::sum);
        observerDewards.merge(death.actor(), 1, Integer::sum);
    }

    private static boolean protectiveAction(Event e) {
        if (e.effect == null) return false;
        if (e.kind.equals("ITEM") || e.kind.equals("ABILITY")) return PROTECTION.contains(e.effect);
        if (!e.kind.equals("MODIFIER_ADD") || !e.effect.startsWith("modifier_")) return false;
        String name = e.effect.substring("modifier_".length());
        return PROTECTION.stream().anyMatch(key -> name.equals(key) || name.startsWith(key + "_"));
    }

    private static void close(Map<Effect,Interval> active,Map<Effect,List<Interval>> intervals,Effect k,double t) {
        Interval i = active.remove(k);
        if (i == null) return;
        intervals.computeIfAbsent(new Effect(k.actor,k.target,""),unused -> new ArrayList<>())
            .add(new Interval(i.start,Math.min(t,i.end)));
    }
}

