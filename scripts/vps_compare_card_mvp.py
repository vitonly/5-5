"""Audit the latest five played cards with uploaded replays using local Steam files."""
import json
import os
import re
import shlex
import sys
import time
from pathlib import Path

import paramiko
from vps_pull_backup import HOST, SSH_KEY
ROOT = Path(__file__).resolve().parents[1]
JAVA21 = "/usr/lib/jvm/java-21-openjdk-amd64"
APP = "/var/www/startplus/app"
REGRESSION_MATCH_ID = "9103982542"
DEFAULT_DEMOS = Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Steam/steamapps/common/dota 2 beta/game/dota/replays"

DEMO_NAME = re.compile(r"([0-9]+)(?:_[0-9]+)?\.dem(?:\.(?:gz|bz2|zst))?", re.I)


def resolve_demo_ids(manifest, demos):
    files = {}
    for path in sorted(demos.iterdir()):
        name = DEMO_NAME.fullmatch(path.name)
        if name and path.is_file():
            files.setdefault(name[1], path)
    for card in manifest:
        stored = str(card["matchId"] or "")
        if not stored.isascii() or not stored.isdecimal() or stored in files or int(stored) >= 2**32:
            continue
        matches = [full for full in files if int(full) >= 2**32 and int(full) % 2**32 == int(stored)]
        if len(matches) == 1:
            card["storedMatchId"] = stored
            card["matchId"] = matches[0]
            print(f"Восстановлен ID карты: {stored} -> {matches[0]}", flush=True)
    return files


def run(client, command, timeout=360, report=False):
    _, stdout, _ = client.exec_command(command + " 2>&1", timeout=timeout)
    output = stdout.read().decode("utf-8", errors="replace")
    if stdout.channel.recv_exit_status():
        raise RuntimeError((output if report else output[-4000:]) or "Команда на VPS завершилась с ошибкой")
    return output.strip()


def audit(client, scratch, demos):
    run(client, f"mkdir -p {scratch}/scripts {scratch}/src/lib {scratch}/dem && ln -s {APP}/node_modules {scratch}/node_modules && ln -s {APP}/src/lib/match-score.ts {scratch}/src/lib/match-score.ts")
    with client.open_sftp() as sftp:
        for rel in ("scripts/compare-card-mvp.ts", "src/lib/card-mvp.ts"):
            sftp.put(str(ROOT / rel), f"{scratch}/{rel}")
        cli = f"cd {APP} && node --env-file=.env --import tsx {scratch}/scripts/compare-card-mvp.ts"
        manifest = json.loads(run(client, cli + " --manifest"))
        print(f"Сыгранных карт с загруженной статистикой: {len(manifest)}", flush=True)
        local_demos = resolve_demo_ids(manifest, demos)
        with sftp.file(f"{scratch}/manifest.json", "wb") as out:
            out.write(json.dumps(manifest, ensure_ascii=False).encode())
        match_ids = dict.fromkeys([REGRESSION_MATCH_ID, *(str(card["matchId"] or "") for card in manifest)])
        uploaded = {}
        for match_id in match_ids:
            file = local_demos.get(match_id)
            if file:
                print(f"Передаю {file.name}", flush=True)
                sftp.put(str(file), f"{scratch}/dem/{file.name}")
                uploaded[match_id] = file.name
        run(client, f"mkdir -p {scratch}/parser/src/main/java/ru/startdota/parser")
        for file in [ROOT / "parser/pom.xml", *(ROOT / "parser/src").rglob("*.java")]:
            sftp.put(str(file), f"{scratch}/{file.relative_to(ROOT).as_posix()}")

    print("Собираю отдельный экземпляр парсера для сравнения", flush=True)
    run(client, f"cd {scratch}/parser && JAVA_HOME={JAVA21} mvn -q package", timeout=1200)
    env = f"export JAVA_BIN={JAVA21}/bin/java PARSER_JAR={scratch}/parser/target/startplus-parser.jar"
    regression_error = None
    regression_file = uploaded.get(REGRESSION_MATCH_ID)
    if regression_file:
        try:
            print(run(client, f"{env} && {cli} --replay {scratch}/dem/{regression_file} {REGRESSION_MATCH_ID}"))
        except RuntimeError as error:
            regression_error = f"{REGRESSION_MATCH_ID}: {error}"
    else:
        regression_error = f"Исходная демка {REGRESSION_MATCH_ID} отсутствует"
    if regression_error:
        print(regression_error, file=sys.stderr, flush=True)
    print(run(client, f"{env} && {cli} {scratch}/dem --from {scratch}/manifest.json", timeout=1800, report=True))
    if regression_error:
        raise RuntimeError(regression_error)


def main():
    demos = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DEMOS
    if not demos.is_dir():
        raise SystemExit(f"Не найден каталог демок: {demos}")
    try:
        auth = {"key_filename": str(SSH_KEY), "allow_agent": False, "look_for_keys": False} if SSH_KEY.is_file() else {}
    except PermissionError:
        auth = {}
    for attempt in range(1, 4):
        with paramiko.SSHClient() as client:
            client.load_system_host_keys()
            client.set_missing_host_key_policy(paramiko.WarningPolicy())
            try:
                client.connect(HOST, username="root", timeout=25, banner_timeout=25,
                               password=os.getenv("VPS_ROOT_PASSWORD"), **auth)
            except paramiko.SSHException as error:
                transient = str(error) == "No existing session" or "Error reading SSH protocol banner" in str(error)
                if attempt == 3 or not transient:
                    raise
                print(f"VPS не прислал приветствие SSH. Повтор подключения ({attempt + 1}/3)…", flush=True)
            else:
                scratch = run(client, "mktemp -d /tmp/startplus-mvp-XXXXXXXX")
                if not re.fullmatch(r"/tmp/startplus-mvp-[A-Za-z0-9]{8}", scratch):
                    raise RuntimeError("Некорректный путь временного каталога")
                try:
                    audit(client, scratch, demos)
                finally:
                    run(client, "rm -rf -- " + shlex.quote(scratch))
                return
        time.sleep(4 * attempt)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, paramiko.SSHException) as error:
        raise SystemExit(str(error))

