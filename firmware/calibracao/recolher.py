#!/usr/bin/env python3
"""Consola serie que guarda cada captura em CSV e valida integridade no .log."""
import argparse
import datetime as dt
import pathlib
import re
import sys
import threading
import time
import serial

MIN_AMOSTRAS_JANELA = 200
CSV_LINE_RE = re.compile(r'-?\d+\.\d+,-?\d+\.\d+,-?\d+\.\d+')
KV_RE = re.compile(r'(\w+)=([^\s]+)')


def avaliar_captura(line, prefix, rows, unexpected):
    meta = dict(KV_RE.findall(line))
    avisos = []

    amostras = int(meta['amostras']) if 'amostras' in meta and meta['amostras'].isdigit() else None
    slots_perdidos = int(meta.get('slots_perdidos', 0))
    linhas_descartadas = int(meta.get('linhas_descartadas', 0))
    invalidas = int(meta.get('invalidas', 0))

    if amostras is not None and rows != amostras:
        avisos.append(f'linhas_csv={rows} != amostras_esp32={amostras}')
    if slots_perdidos > 0:
        avisos.append(f'slots_perdidos={slots_perdidos}')
    if linhas_descartadas > 0:
        avisos.append(f'linhas_descartadas={linhas_descartadas}')
    if invalidas > 0:
        avisos.append(f'invalidas={invalidas}')
    if unexpected > 0:
        avisos.append(f'linhas_inesperadas={unexpected}')
    if rows < MIN_AMOSTRAS_JANELA:
        avisos.append(f'poucas_amostras={rows} (<{MIN_AMOSTRAS_JANELA})')

    nome = f'{prefix.name}.csv'
    if avisos:
        return f"# [AVISO] {nome} ({rows} linhas): {'; '.join(avisos)}"
    return f'# [OK] {nome} ({rows} linhas gravadas, sem perdas nem divergencias)'


parser = argparse.ArgumentParser()
parser.add_argument('--port', required=True)
parser.add_argument('--classe', required=True)
parser.add_argument('--pessoa', required=True)
parser.add_argument('--destino', default='data')
a = parser.parse_args()

for v in (a.classe, a.pessoa):
    if not re.fullmatch(r'[A-Za-z0-9-]+', v):
        parser.error('classe e pessoa: usar apenas letras, numeros e hifen')

out = pathlib.Path(a.destino)
out.mkdir(parents=True, exist_ok=True)
ser = serial.Serial(a.port, 115200, timeout=0.2)
print('A aguardar arranque da placa; escreva comandos e Enter.', flush=True)
time.sleep(2)

lock = threading.Lock()
stop_event = threading.Event()
state = {
    'csv': None,
    'log': None,
    'prefix': None,
    'pending': [],
    'rows': 0,
    'unexpected': 0,
}


def reader():
    try:
        while not stop_event.is_set() and ser.is_open:
            raw = ser.readline()
            if not raw:
                continue
            line = raw.decode('utf-8', errors='replace').strip()
            if not line:
                continue

            with lock:
                if line.startswith('# inicio '):
                    stamp = dt.datetime.now().strftime('%Y%m%d_%H%M%S')
                    state['prefix'] = out / f'{a.classe}__{a.pessoa}__{stamp}'
                    state['pending'] = [line]
                    state['rows'] = 0
                    state['unexpected'] = 0
                elif line == 'ax,ay,az' and state['prefix']:
                    p = state['prefix']
                    csv_path = pathlib.Path(str(p) + '.csv')
                    log_path = pathlib.Path(str(p) + '.log')
                    if csv_path.exists() or log_path.exists():
                        print(f'# [AVISO] {csv_path.name} ja existe; envie stop e aguarde 1 s antes de novo start', flush=True)
                        state['prefix'] = None
                        state['pending'] = []
                        continue
                    try:
                        csv_f = open(csv_path, 'x', encoding='utf-8', newline='')
                        log_f = open(log_path, 'x', encoding='utf-8')
                    except FileExistsError:
                        print(f'# [AVISO] {csv_path.name} ja existe; envie stop e aguarde 1 s antes de novo start', flush=True)
                        state['prefix'] = None
                        state['pending'] = []
                        continue
                    state['csv'] = csv_f
                    state['log'] = log_f
                    state['csv'].write(line + '\n')
                    state['log'].write('\n'.join(state['pending']) + '\n')
                    print(f'Gravando {csv_path}', flush=True)
                elif state['csv'] and line.startswith('# fim '):
                    veredito = avaliar_captura(line, state['prefix'], state['rows'], state['unexpected'])
                    state['log'].write(line + '\n')
                    state['log'].write(veredito + '\n')
                    state['csv'].close()
                    state['log'].close()
                    state.update(csv=None, log=None, prefix=None, pending=[], rows=0, unexpected=0)
                    print(line, flush=True)
                    print(veredito, flush=True)
                elif state['csv']:
                    if CSV_LINE_RE.fullmatch(line):
                        state['csv'].write(line + '\n')
                        state['rows'] += 1
                    else:
                        state['log'].write('# linha inesperada: ' + line + '\n')
                        state['unexpected'] += 1
                else:
                    print(line, flush=True)
    except (OSError, serial.SerialException) as exc:
        if not stop_event.is_set():
            print(f'Erro de leitura/gravação: {exc}', file=sys.stderr, flush=True)
            ser.close()


thread = threading.Thread(target=reader, daemon=True)
thread.start()

try:
    for cmd in sys.stdin:
        if not ser.is_open:
            break
        ser.write((cmd.strip() + '\n').encode())
except (KeyboardInterrupt, serial.SerialException):
    pass
finally:
    with lock:
        em_captura = state['csv'] is not None
    if ser.is_open and em_captura:
        ser.write(b'stop\n')
        ser.flush()
        for _ in range(10):
            time.sleep(0.1)
            with lock:
                if state['csv'] is None:
                    break
    stop_event.set()
    thread.join(timeout=1)
    if ser.is_open:
        ser.close()
    with lock:
        if state['log']:
            state['log'].write('# [AVISO] captura interrompida antes de receber # fim\n')
        for key in ('csv', 'log'):
            if state[key]:
                state[key].close()
                state[key] = None