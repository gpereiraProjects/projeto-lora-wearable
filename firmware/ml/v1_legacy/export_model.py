#!/usr/bin/env python3
"""
Exporta o modelo treinado (fall_model.joblib) para um header C++ (fall_model.h)
que o ESP32 consegue correr sem bibliotecas de ML.

Uso:
    python export_model.py                       # usa fall_model.joblib
    python export_model.py --max-trees 40        # modelo mais pequeno
    python export_model.py --out resultado/fall_model.h

Se o sketch não couber na flash, reduz --max-trees (ou volta a treinar com
menos árvores / min_samples_leaf maior no fall_detector.py).
"""
import argparse
import sys
from pathlib import Path

import joblib
import numpy as np

EXPECTED_FEATURES = 19   # tem de coincidir com features() do fall_detector.py


def cfloat(x):
    s = f"{float(x):.9g}"
    if "." not in s and "e" not in s and "n" not in s:
        s += ".0"
    return s + "f"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=str(Path(__file__).resolve().parent / 'resultado/fall_model.joblib'))
    ap.add_argument("--out", default=str(Path(__file__).resolve().parent / 'resultado/fall_model.h'))
    ap.add_argument("--max-trees", type=int, default=60)
    args = ap.parse_args()

    clf = joblib.load(args.model)
    if clf.n_features_in_ != EXPECTED_FEATURES:
        sys.exit(f"O modelo tem {clf.n_features_in_} features, esperava {EXPECTED_FEATURES}.")
    cls1 = list(clf.classes_).index(1)
    trees = clf.estimators_[: args.max_trees]

    nodes, offsets, py_trees, total = [], [], [], 0
    for est in trees:
        t = est.tree_
        n = t.node_count
        if n >= 32000:
            sys.exit("Árvore demasiado grande para índices int16. Reduz a profundidade.")
        offsets.append(total)
        py_nodes = []
        for i in range(n):
            if t.children_left[i] == -1:
                v = t.value[i, 0]
                p = float(v[cls1] / v.sum())
                nodes.append(f"{{-1,0,0,{cfloat(p)}}}")
                py_nodes.append((-1, 0, 0, np.float32(p)))
            else:
                nodes.append(f"{{{int(t.feature[i])},{int(t.children_left[i])},"
                             f"{int(t.children_right[i])},{cfloat(t.threshold[i])}}}")
                py_nodes.append((int(t.feature[i]), int(t.children_left[i]),
                                 int(t.children_right[i]), np.float32(t.threshold[i])))
        py_trees.append(py_nodes)
        total += n

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, "w") as f:
        f.write("// Gerado por export_model.py - NAO EDITAR\n#pragma once\n#include <stdint.h>\n\n")
        f.write(f"#define N_TREES {len(trees)}\n\n")
        f.write("struct FallNode { int8_t feat; int16_t left; int16_t right; float thr; };\n\n")
        f.write(f"static const uint32_t TREE_OFFSET[N_TREES] = {{{','.join(map(str, offsets))}}};\n\n")
        f.write("static const FallNode FALL_NODES[] = {\n")
        for i in range(0, len(nodes), 8):
            f.write("  " + ",".join(nodes[i:i + 8]) + ",\n")
        f.write("};\n\n")
        f.write("// Devolve a probabilidade de queda (media das arvores)\n")
        f.write("static inline float fallPredict(const float *f) {\n")
        f.write("  float sum = 0;\n")
        f.write("  for (int t = 0; t < N_TREES; t++) {\n")
        f.write("    const FallNode *base = &FALL_NODES[TREE_OFFSET[t]];\n")
        f.write("    int n = 0;\n")
        f.write("    while (base[n].feat >= 0) n = (f[base[n].feat] <= base[n].thr) ? base[n].left : base[n].right;\n")
        f.write("    sum += base[n].thr;\n")
        f.write("  }\n")
        f.write("  return sum / N_TREES;\n}\n")

    print(f"{len(trees)} árvores, {total} nós, ~{total * 12 / 1024:.0f} KB de flash -> {out}")

    # Verificação: percurso das árvores exportadas vs. sklearn
    try:
        from fall_detector import load_dataset
        X, y, _ = load_dataset()
    except SystemExit:
        print("Sem dados em data/, verificação ignorada.")
        return
    except Exception as e:
        print(f"Verificação ignorada ({e}).")
        return
    X32 = X.astype(np.float32)
    idx = np.random.default_rng(0).choice(len(X32), size=min(300, len(X32)), replace=False)
    ref = np.mean([e.predict_proba(X32[idx])[:, cls1] for e in trees], axis=0)
    mine = []
    for x in X32[idx]:
        s = 0.0
        for nd in py_trees:
            n = 0
            while nd[n][0] >= 0:
                n = nd[n][1] if x[nd[n][0]] <= nd[n][3] else nd[n][2]
            s += float(nd[n][3])
        mine.append(s / len(py_trees))
    diff = np.abs(ref - np.array(mine))
    print(f"Verificação: diferença máxima {diff.max():.5f}, média {diff.mean():.6f} (deve ser ~0)")


if __name__ == "__main__":
    main()
