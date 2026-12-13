#!/usr/bin/env python3
"""
Deteção de quedas com ESP32 + ADXL345.

Dependências:
    pip install pyserial numpy scikit-learn joblib

Uso:
    # 1) Recolher amostras (o ESP32 tem de estar a enviar "ax,ay,az" a 100 Hz)
    python fall_detector.py collect --port COM3 --label fall   --person ana --duration 5 --repeat 10
    python fall_detector.py collect --port COM3 --label walk   --person ana --duration 20 --repeat 3
    python fall_detector.py collect --port COM3 --label sit    --person ana --duration 8 --repeat 5

    # 2) Treinar
    python fall_detector.py train

    # 3) Usar em tempo real
    python fall_detector.py run --port COM3 --threshold 0.8

Notas:
  - Qualquer label diferente de "fall" conta como "não-queda" (ADL).
  - Nas gravações de queda, faz a queda a meio da gravação (ex.: ~2 s depois do GO).
  - Só as janelas com um pico de impacto são usadas como "queda"; o resto é descartado.
  - Usa várias pessoas (--person) para a avaliação ser honesta.
"""
import argparse
import sys
import time
from collections import deque
from pathlib import Path

import numpy as np

FS = 100                  # Hz (tem de coincidir com o ESP32)
WIN = 2 * FS              # janela de 2 s
STEP = WIN // 2           # sobreposição de 50% para não-quedas
STEP_FALL = WIN // 8      # passo menor nas quedas (mais exemplos do impacto)
FALL_PEAK_G = 2.0         # pico mínimo para uma janela de gravação "fall" contar
DATA_DIR = Path(__file__).resolve().parent.parent / 'datasets' / 'v1'
MODEL_PATH = Path(__file__).resolve().parent / 'resultado' / 'fall_model.joblib'


# ----------------------------------------------------------------- serial
def open_serial(port, baud=115200):
    import serial
    ser = serial.Serial(port, baud, timeout=1)
    time.sleep(2)            # o ESP32 reinicia ao abrir a porta
    ser.reset_input_buffer()
    return ser


def read_sample(ser):
    """Devolve (ax, ay, az) ou None se a linha for inválida."""
    try:
        line = ser.readline().decode(errors="ignore").strip()
        parts = line.split(",")
        if len(parts) != 3:
            return None
        return tuple(float(p) for p in parts)
    except (ValueError, UnicodeDecodeError):
        return None


# ----------------------------------------------------------------- features
def features(w):
    """w: array (N, 3) em g -> vetor de features."""
    mag = np.linalg.norm(w, axis=1)
    jerk = np.abs(np.diff(mag)) * FS
    peak = int(np.argmax(mag))
    before = mag[: peak + 1]
    after = mag[min(peak + FS // 4, len(mag) - 1):]
    post_std = after.std() if len(after) > 5 else 0.0
    return np.array([
        mag.mean(), mag.std(), mag.max(), mag.min(), mag.max() - mag.min(),
        before.min(),                    # mínimo antes do pico (queda livre)
        jerk.max(), jerk.mean(),
        post_std,                        # imobilidade após o impacto
        after.mean() if len(after) else 0.0,
        *w.mean(axis=0),                 # orientação média
        *w.std(axis=0),
        *(w[-FS // 2:].mean(axis=0)),    # orientação no fim da janela
    ])


# ----------------------------------------------------------------- collect
def cmd_collect(args):
    DATA_DIR.mkdir(exist_ok=True)
    ser = open_serial(args.port)
    for i in range(1, args.repeat + 1):
        input(f"\n[{i}/{args.repeat}] '{args.label}' - prime Enter para começar...")
        for c in (3, 2, 1):
            print(c, end=" ", flush=True)
            time.sleep(1)
        print("GO!")
        ser.reset_input_buffer()
        rows, t0 = [], time.time()
        while time.time() - t0 < args.duration:
            s = read_sample(ser)
            if s:
                rows.append(s)
        stamp = time.strftime("%Y%m%d_%H%M%S")
        path = DATA_DIR / f"{args.label}__{args.person}__{stamp}.csv"
        np.savetxt(path, np.array(rows), delimiter=",", header="ax,ay,az", comments="", fmt="%.4f")
        rate = len(rows) / args.duration
        print(f"Guardado {path} ({len(rows)} amostras, ~{rate:.0f} Hz)")
        if abs(rate - FS) > 15:
            print(f"AVISO: taxa diferente de {FS} Hz, verifica o sketch do ESP32.")
    ser.close()


# ----------------------------------------------------------------- train
def load_dataset():
    X, y, groups = [], [], []
    files = sorted(DATA_DIR.glob("*.csv"))
    if not files:
        sys.exit(f"Sem ficheiros em {DATA_DIR}/. Corre primeiro o modo 'collect'.")
    for f in files:
        label, person, _ = f.stem.split("__", 2)
        is_fall = label == "fall"
        data = np.loadtxt(f, delimiter=",", skiprows=1)
        if data.ndim != 2 or len(data) < WIN:
            print(f"A ignorar {f.name} (demasiado curto)")
            continue
        step = STEP_FALL if is_fall else STEP
        for s in range(0, len(data) - WIN + 1, step):
            w = data[s:s + WIN]
            if is_fall and np.linalg.norm(w, axis=1).max() < FALL_PEAK_G:
                continue     # janela sem impacto numa gravação de queda
            X.append(features(w))
            y.append(1 if is_fall else 0)
            groups.append(person)
    return np.array(X), np.array(y), np.array(groups)


def cmd_train(args):
    import joblib
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.metrics import classification_report, confusion_matrix
    from sklearn.model_selection import (LeaveOneGroupOut, StratifiedKFold,
                                         cross_val_predict)

    X, y, groups = load_dataset()
    print(f"Janelas: {len(y)} | quedas: {int(y.sum())} | não-quedas: {int((y == 0).sum())}")
    print(f"Pessoas: {sorted(set(groups))}")
    if y.sum() == 0 or (y == 0).sum() == 0:
        sys.exit("Precisas de exemplos das duas classes (fall e não-fall).")

    clf = RandomForestClassifier(n_estimators=300, class_weight="balanced",
                                 min_samples_leaf=2, random_state=0, n_jobs=-1)

    if len(set(groups)) >= 2:
        print("Validação: leave-one-person-out")
        pred = cross_val_predict(clf, X, y, groups=groups, cv=LeaveOneGroupOut())
    else:
        print("AVISO: só há uma pessoa, a validação é otimista. Grava mais pessoas.")
        pred = cross_val_predict(clf, X, y, cv=StratifiedKFold(5, shuffle=True, random_state=0))

    print(classification_report(y, pred, target_names=["não-queda", "queda"], digits=3))
    print("Matriz de confusão [linhas=real, colunas=previsto]:")
    print(confusion_matrix(y, pred))

    clf.fit(X, y)
    joblib.dump(clf, MODEL_PATH)
    print(f"\nModelo guardado em {MODEL_PATH}")


# ----------------------------------------------------------------- run
def on_fall(prob):
    """Ação ao detetar uma queda. Personaliza (buzzer, Telegram, MQTT, ...)."""
    print(f"\n*** QUEDA DETETADA (prob={prob:.2f}) ***  {time.strftime('%H:%M:%S')}")


def cmd_run(args):
    import joblib
    if not MODEL_PATH.exists():
        sys.exit("Modelo não encontrado. Corre primeiro 'train'.")
    clf = joblib.load(MODEL_PATH)
    ser = open_serial(args.port)
    buf = deque(maxlen=WIN)
    step_run = FS // 4                # avalia 4x por segundo
    count, last_alert = 0, 0.0
    print("A monitorizar... (Ctrl+C para sair)")
    try:
        while True:
            s = read_sample(ser)
            if not s:
                continue
            buf.append(s)
            count += 1
            if len(buf) < WIN or count % step_run:
                continue
            w = np.array(buf)
            # pré-filtro barato: só corre o modelo se houver um impacto na janela
            if np.linalg.norm(w, axis=1).max() < FALL_PEAK_G:
                continue
            prob = clf.predict_proba(features(w).reshape(1, -1))[0, 1]
            if prob >= args.threshold and time.time() - last_alert > args.cooldown:
                last_alert = time.time()
                on_fall(prob)
    except KeyboardInterrupt:
        print("\nTerminado.")
    finally:
        ser.close()


# ----------------------------------------------------------------- main
def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("collect", help="gravar amostras etiquetadas")
    c.add_argument("--port", required=True)
    c.add_argument("--label", required=True, help="ex.: fall, walk, sit, stairs")
    c.add_argument("--person", default="p1")
    c.add_argument("--duration", type=float, default=5.0, help="segundos por gravação")
    c.add_argument("--repeat", type=int, default=1)
    c.set_defaults(func=cmd_collect)

    t = sub.add_parser("train", help="treinar e guardar o modelo")
    t.set_defaults(func=cmd_train)

    r = sub.add_parser("run", help="deteção em tempo real")
    r.add_argument("--port", required=True)
    r.add_argument("--threshold", type=float, default=0.8)
    r.add_argument("--cooldown", type=float, default=5.0, help="segundos entre alertas")
    r.set_defaults(func=cmd_run)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
