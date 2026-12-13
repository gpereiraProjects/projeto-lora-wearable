"""Reproducible, offline audit. Does not write to model inputs or wearable.

python audit.py --source <model-root> --compiler <g++.exe> --out <results-dir>
Dependencies: numpy, scikit-learn==1.9.1, scipy, joblib.
Outputs and temporary native binaries go to --out (default: a temp directory).
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import warnings
import sys

import numpy as np


def metrics(y, p, threshold, gate=None):
    # sklearn argmax resolves a 0.5 tie to class 0; runtime uses >= 0.8.
    pred = p > threshold if threshold == .5 else p >= threshold
    if gate is not None:
        pred &= gate
    tn = int(np.sum((y == 0) & ~pred))
    fp = int(np.sum((y == 0) & pred))
    fn = int(np.sum((y == 1) & ~pred))
    tp = int(np.sum((y == 1) & pred))
    return dict(tn=tn, fp=fp, fn=fn, tp=tp,
                accuracy=(tn + tp) / len(y),
                recall=tp / max(1, tp + fn),
                precision=tp / max(1, tp + fp),
                specificity=tn / max(1, tn + fp),
                f1=2 * tp / max(1, 2 * tp + fp + fn))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source', type=Path, default=Path(__file__).resolve().parents[3] / 'firmware/ml/v1_legacy')
    ap.add_argument('--data', type=Path, help='CSV V1 locais; por omissao firmware/ml/datasets/v1')
    ap.add_argument('--model', type=Path, help='Modelo historico a auditar; por omissao o baseline V1 consolidado')
    ap.add_argument('--header', type=Path, help='Header correspondente ao modelo auditado')
    ap.add_argument('--compiler', default='g++')
    ap.add_argument('--out', type=Path)
    args = ap.parse_args()
    src = args.source.resolve()
    data = args.data or src.parent / 'datasets/v1'
    model = args.model or src / 'resultado/fall_model.joblib'
    header = args.header or src / 'resultado/fall_model.h'
    if not any(data.glob('*.csv')):
        ap.error('Instalar os CSV V1 locais ou indicar --data <pasta>')
    sys.dont_write_bytecode = True
    out = args.out or Path(tempfile.mkdtemp(prefix='guardian-fall-audit-'))
    out.mkdir(parents=True, exist_ok=True)
    spec = importlib.util.spec_from_file_location('audited_features', src / 'fall_detector.py')
    fd = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fd)
    report = dict(source_hashes={
        p.relative_to(src).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(src.rglob('*')) if p.is_file() and '__pycache__' not in p.parts
    })
    records, windows, ys, groups, starts, uniform, ugroups, ustarts = [], [], [], [], [], [], [], []
    for i, p in enumerate(sorted(data.glob('*.csv'))):
        a = np.loadtxt(p, delimiter=',', skiprows=1)
        label, person, _ = p.stem.split('__', 2)
        mag = np.linalg.norm(a, axis=1)
        exceed = np.any(np.abs(a) > 3, axis=1)
        r = dict(file=p.name, label=label, person=person, n=len(a),
                 min_axis=a.min(axis=0).tolist(), max_axis=a.max(axis=0).tolist(),
                 min_mag=float(mag.min()), max_mag=float(mag.max()),
                 clipped_max_mag=float(np.linalg.norm(np.clip(a, -3, 3), axis=1).max()),
                 axis_exceed_counts=(np.abs(a) > 3).sum(axis=0).tolist(),
                 samples_exceed_3g=int(exceed.sum()),
                 samples_mag_gt_3g=int((mag > 3).sum()),
                 finite=bool(np.isfinite(a).all()),
                 unique_rows=len(np.unique(a, axis=0)))
        records.append(r)
        for s in range(0, len(a) - fd.WIN + 1, fd.STEP_FALL if label == 'fall' else fd.STEP):
            w = a[s:s + fd.WIN]
            if label == 'fall' and np.linalg.norm(w, axis=1).max() < fd.FALL_PEAK_G:
                continue
            windows.append(w); ys.append(int(label == 'fall')); groups.append(i); starts.append(s)
        # Exact first complete evaluation of the supplied Arduino sketch: sample 224.
        for s in range(24, len(a) - fd.WIN + 1, 25):
            uniform.append(a[s:s + fd.WIN]); ugroups.append(i); ustarts.append(s)
    report['records'] = records
    for label in ('fall', 'walk'):
        rr = [r for r in records if r['label'] == label]
        report[label + '_summary'] = dict(
            recordings=len(rr), samples=sum(r['n'] for r in rr),
            recordings_exceed_3g=sum(r['samples_exceed_3g'] > 0 for r in rr),
            samples_exceed_3g=sum(r['samples_exceed_3g'] for r in rr),
            samples_mag_gt_3g=sum(r['samples_mag_gt_3g'] for r in rr),
            min_axis=np.min([r['min_axis'] for r in rr], axis=0).tolist(),
            max_axis=np.max([r['max_axis'] for r in rr], axis=0).tolist(),
            min_mag=min(r['min_mag'] for r in rr), max_mag=max(r['max_mag'] for r in rr))
    w = np.array(windows); wc = np.clip(w, -3, 3)
    y = np.array(ys); g = np.array(groups); starts = np.array(starts)
    u = np.array(uniform); uc = np.clip(u, -3, 3); ug = np.array(ugroups)
    X = np.array([fd.features(a) for a in w]); Xc = np.array([fd.features(a) for a in wc])
    U = np.array([fd.features(a) for a in u]); Uc = np.array([fd.features(a) for a in uc])
    report['windows'] = dict(total=len(y), fall=int(y.sum()), walk=int((y == 0).sum()),
                             clipped=int(np.any(w != wc, axis=(1, 2)).sum()),
                             fall_clipped=int(np.sum((y == 1) & np.any(w != wc, axis=(1, 2)))),
                             stream=len(u), features_max_clip_change=float(np.abs(X-Xc).max()))
    report['impact_gate_only'] = metrics(y, np.ones(len(y)), .8, X[:, 2] >= 2)
    compiler = str(Path(args.compiler).resolve()) if Path(args.compiler).exists() else args.compiler
    exe = out / 'native_parity.exe'
    cpp = Path(__file__).with_name('native_parity.cpp')
    env = os.environ.copy()
    env['PATH'] = str(Path(compiler).parent) + os.pathsep + env['PATH']
    command = [compiler, '-std=c++17', '-O2', '-Wall', '-Wextra', '-Werror',
               '-I' + str(src), '-I' + str(header.parent), str(cpp), '-o', str(exe)]
    subprocess.run(command, env=env, check=True, capture_output=True)
    sizes = list(map(int, subprocess.check_output([str(exe), '--sizes'], env=env).split()))
    report['native_sizes'] = dict(zip(['node_bytes', 'nodes_bytes', 'offsets_bytes', 'node_count'], sizes))
    allw = np.concatenate([w, wc, u, uc])
    allx = np.concatenate([X, Xc, U, Uc])
    packed = np.concatenate([allw.reshape(len(allw), -1), allx], axis=1).astype('<f4')
    packed.tofile(out / 'native_input.bin')
    subprocess.run([str(exe), str(out / 'native_input.bin'), str(out / 'native_output.bin')], env=env, check=True)
    native = np.fromfile(out / 'native_output.bin', dtype='<f4').reshape(-1, 21)
    np.savez_compressed(out / 'parity_vectors.npz', windows=allw, python_features=allx, native=native)
    report['native_feature_parity'] = dict(windows=len(allw),
        max_abs_per_feature=np.max(np.abs(native[:, :19] - allx), axis=0).tolist(),
        atol_1e_4_rtol_1e_5=bool(np.allclose(native[:, :19], allx, atol=1e-4, rtol=1e-5)),
        feature_vs_python_input_prob_max_delta=float(np.abs(native[:, 19]-native[:, 20]).max()))
    (out / 'results.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    try:
        import joblib
        import scipy
        import sklearn
        from sklearn.base import clone
        from sklearn.model_selection import GroupKFold, LeaveOneGroupOut, StratifiedKFold
    except ImportError as e:
        print('Stats and native parity completed; sklearn stage pending:', e)
        print(out)
        return
    report['versions'] = dict(numpy=np.__version__, scipy=scipy.__version__, sklearn=sklearn.__version__, joblib=joblib.__version__)
    with warnings.catch_warnings(record=True) as caught:
        clf = joblib.load(model)
    report['load_warnings'] = [str(x.message) for x in caught]
    report['model'] = dict(type=type(clf).__name__, params=clf.get_params(),
        classes=clf.classes_.tolist(), n_features=int(clf.n_features_in_),
        tree_nodes=sum(e.tree_.node_count for e in clf.estimators_),
        max_depth=max(e.tree_.max_depth for e in clf.estimators_),
        depth_counts={str(d): sum(e.tree_.max_depth == d for e in clf.estimators_) for d in sorted(set(e.tree_.max_depth for e in clf.estimators_))},
        importances=clf.feature_importances_.tolist(),
        first60_nodes=sum(e.tree_.node_count for e in clf.estimators_[:60]))
    refit = clone(clf).fit(X, y)
    report['model']['refit_same_training_arrays_identical_trees'] = all(
        np.array_equal(a.tree_.__getstate__()['nodes'], b.tree_.__getstate__()['nodes']) and
        np.array_equal(a.tree_.value, b.tree_.value)
        for a, b in zip(refit.estimators_, clf.estimators_))
    def proba(model, data, n=300):
        return np.mean([e.predict_proba(data.astype(np.float32))[:, 1] for e in model.estimators_[:n]], axis=0)
    ref60 = proba(clf, allx, 60)
    ref300 = proba(clf, allx)
    report['model_parity'] = dict(
        c_from_python_features_max_delta=float(np.abs(ref60-native[:, 20]).max()),
        c_from_c_features_max_delta=float(np.abs(ref60-native[:, 19]).max()),
        threshold_08_mismatches=int(np.sum((ref60 >= .8) != (native[:, 19] >= .8))),
        full300_vs60_max_delta=float(np.abs(ref300-ref60).max()),
        full300_vs60_threshold08_mismatches=int(np.sum((ref300 >= .8) != (ref60 >= .8))))
    export = out / 'reexport_model.h'
    subprocess.run([sys.executable, '-B', str(src / 'export_model.py'),
                    '--model', str(model), '--out', str(export)],
                   cwd=src, env=env, check=True, capture_output=True)
    report['model_parity']['reexport_matches_header_normalized_newlines'] = (
        export.read_text() == header.read_text())
    report['model_parity']['max_delta_by_segment'] = {}
    offset = 0
    for label, length in [('train_raw', len(X)), ('train_clipped', len(Xc)),
                          ('stream_raw', len(U)), ('stream_clipped', len(Uc))]:
        a = slice(offset, offset + length)
        report['model_parity']['max_delta_by_segment'][label] = dict(
            max_delta=float(np.abs(ref300[a]-ref60[a]).max()),
            threshold08_mismatches=int(np.sum((ref300[a] >= .8) != (ref60[a] >= .8))))
        offset += length
    report['frozen_resubstitution'] = {}
    for name, data in [('raw', X), ('clipped', Xc)]:
        for n in (300, 60):
            p = proba(clf, data, n)
            report['frozen_resubstitution'][f'{name}_{n}'] = {str(t): metrics(y, p, t) for t in (.5, .8)}
    report['cv'] = {}
    schemes = [('stratified_window_5', StratifiedKFold(5, shuffle=True, random_state=0)),
               ('group_recording_5', GroupKFold(5)), ('leave_one_recording_out', LeaveOneGroupOut())]
    for scheme, splitter in schemes:
        splits = list(splitter.split(X, y, g))
        shared = overlapping = 0
        for train, test in splits:
            shared += sum(np.any(g[train] == g[i]) for i in test)
            overlapping += sum(np.any((g[train] == g[i]) & (np.abs(starts[train]-starts[i]) < 200)) for i in test)
        result = dict(folds=len(splits), test_windows_with_training_recording=int(shared),
                      test_windows_overlapping_train_samples=int(overlapping), scenarios={})
        for scenario, trainX, testX, streamX in [('raw_to_raw', X, X, U), ('raw_to_clip', X, Xc, Uc), ('clip_to_clip', Xc, Xc, Uc)]:
            preds = {n: np.zeros(len(y)) for n in (300, 60)}
            stream_preds = {n: np.full(len(u), np.nan) for n in (300, 60)}
            for fold, (train, test) in enumerate(splits):
                # Raw->raw and raw->clip deliberately fit independently but deterministically.
                fit = clone(clf).fit(trainX[train], y[train])
                for n in preds:
                    preds[n][test] = proba(fit, testX[test], n)
                    if scheme == 'leave_one_recording_out':
                        take = np.isin(ug, g[test])
                        stream_preds[n][take] = proba(fit, streamX[take], n)
            detail = {}
            for n, p in preds.items():
                detail[str(n)] = {str(t): metrics(y, p, t, testX[:, 2] >= 2) for t in (.5, .8)}
                detail[str(n)]['without_impact_gate'] = {str(t): metrics(y, p, t) for t in (.5, .8)}
                if scheme == 'leave_one_recording_out':
                    sp = stream_preds[n]
                    selected = (sp >= .8) & (streamX[:, 2] >= 2)
                    positive_files = [i for i, r in enumerate(records) if r['label'] == 'fall']
                    negative_files = [i for i, r in enumerate(records) if r['label'] != 'fall']
                    detected = [records[i]['file'] for i in positive_files if np.any(selected & (ug == i))]
                    falsefiles = [records[i]['file'] for i in negative_files if np.any(selected & (ug == i))]
                    falsealerts = 0
                    for i in negative_files:
                        last = -np.inf
                        for k in np.flatnonzero(selected & (ug == i)):
                            now = (ustarts[k] + 199) / 100
                            if now - last >= 5:
                                falsealerts += 1; last = now
                    detail[str(n)]['stream_08'] = dict(detected_falls=detected, false_positive_recordings=falsefiles,
                        false_alerts_5s_cooldown=falsealerts,
                        negative_hours=sum(records[i]['n'] / 100 for i in negative_files) / 3600,
                        note='Recording labels only; no true event timestamps; assumes 100 Hz, Arduino phase, no file boundary joins.')
            result['scenarios'][scenario] = detail
        report['cv'][scheme] = result
        (out / 'results.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
        print('Completed', scheme, flush=True)
    print(json.dumps({k: report[k] for k in ['windows', 'native_sizes', 'native_feature_parity', 'model_parity']}, indent=2))
    print('Results:', out)


if __name__ == '__main__':
    main()
