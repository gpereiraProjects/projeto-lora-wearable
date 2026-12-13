#!/usr/bin/env python3
"""Recolha serie ADXL335 v2; importa e valida tambem CSV antigo ax,ay,az."""
import argparse
import bisect
import csv
import datetime as dt
import json
import math
from pathlib import Path
import re
import sys
import threading
import time

CLASSES = ('fall', 'table_rest', 'table_place', 'lie_down', 'wear_handle',
           'sit_hard', 'daily_continuous', 'walk', 'run', 'jump', 'sit',
           'bend', 'stairs-up', 'stairs-down', 'tap')
COLUNAS_V2 = ('t_us', 'seq', 'valid', 'mv_x', 'mv_y', 'mv_z', 'ax', 'ay', 'az')
COLUNAS_V1 = ('ax', 'ay', 'az')
KV = re.compile(r'(\w+)=([^\s]+)')


def parse_meta(line):
    values = dict(KV.findall(line))
    for key in ('zero_mV', 'sens_mV_g'):
        if key in values:
            parts = [float(x) for x in values[key].split(',')]
            if len(parts) != 3 or not all(math.isfinite(x) for x in parts):
                raise ValueError(f'metadados invalidos: {key}')
            values[key] = parts
    if 'fs_hz' in values:
        values['fs_hz'] = int(values['fs_hz'])
    return values


def parse_header(line):
    fields = next(csv.reader([line]))
    if len(fields) != len(set(fields)):
        raise ValueError('cabecalho com colunas repetidas')
    if set(fields) == set(COLUNAS_V2) and len(fields) == len(COLUNAS_V2):
        return fields, 2
    if set(fields) == set(COLUNAS_V1) and len(fields) == len(COLUNAS_V1):
        return fields, 1
    raise ValueError('cabecalho desconhecido')


class Integrity:
    def __init__(self, header):
        self.header, self.version = parse_header(header)
        self.rows = self.invalid = self.gaps = self.duplicates = self.reordered = 0
        self.nonmonotonic_time = self.bad_rows = 0
        self.bad_valid_flag = 0
        self.previous_seq = self.previous_time = None
        self.first_seq = None
        self.highest_seq = None
        self.seen_intervals = []
        self.unique_seq = 0

    def add(self, line):
        fields = next(csv.reader([line]))
        if len(fields) != len(self.header):
            raise ValueError('numero de colunas incorreto')
        row = dict(zip(self.header, fields))
        vals = [float(row[k]) for k in ('ax', 'ay', 'az')]
        if not all(math.isfinite(x) for x in vals):
            raise ValueError('aceleracao nao finita')
        if self.version == 2:
            t, seq, valid = (int(row[k]) for k in ('t_us', 'seq', 'valid'))
            mv = [int(row[k]) for k in ('mv_x', 'mv_y', 'mv_z')]
            if t < 0 or seq < 0 or valid not in (0, 1) or any(v < 0 or v > 65535 for v in mv):
                raise ValueError('timestamp, sequencia, valid ou mV invalido')
            if valid != int(all(100 <= v <= 3200 for v in mv)):
                self.bad_valid_flag += 1
            if self.previous_time is not None and t <= self.previous_time:
                self.nonmonotonic_time += 1
            if self.previous_seq is None:
                self.first_seq = seq
            elif seq < self.previous_seq:
                self.reordered += 1
            # Intervalos compactos detetam duplicados mesmo nao consecutivos,
            # sem manter um inteiro por amostra em sessoes longas.
            intervals = self.seen_intervals
            i = bisect.bisect_right(intervals, (seq, float('inf')))
            if i and intervals[i-1][1] >= seq:
                self.duplicates += 1
            else:
                start = end = seq
                if i and intervals[i-1][1] == seq - 1:
                    i -= 1
                    start = intervals.pop(i)[0]
                if i < len(intervals) and intervals[i][0] == seq + 1:
                    end = intervals.pop(i)[1]
                intervals.insert(i, (start, end))
                self.unique_seq += 1
            self.highest_seq = max(seq, self.highest_seq) if self.highest_seq is not None else seq
            self.gaps = self.highest_seq + 1 - self.unique_seq
            self.invalid += int(not valid)
            self.previous_seq, self.previous_time = seq, t
        self.rows += 1
        return row

    def summary(self, firmware):
        # Os totais do firmware incluem tambem amostras nao transmitidas.
        last_slot = firmware.get('slots_totais')
        trailing = None
        if self.version == 2 and last_slot is not None:
            trailing = max(0, int(last_slot) - 1 - self.highest_seq) if self.highest_seq is not None else int(last_slot)
        return {'formato': self.version, 'linhas_csv': self.rows,
                'lacunas_seq_antes_e_entre_linhas': self.gaps if self.version == 2 else None,
                'lacunas_seq_finais': trailing, 'duplicados_seq': self.duplicates if self.version == 2 else None,
                'seq_fora_de_ordem': self.reordered if self.version == 2 else None,
                't_us_nao_crescente': self.nonmonotonic_time if self.version == 2 else None,
                'valid_0_no_csv': self.invalid if self.version == 2 else None,
                'valid_incoerente_com_mv': self.bad_valid_flag if self.version == 2 else None,
                'linhas_malformadas': self.bad_rows, 'firmware': firmware}


def avaliar_captura(summary):
    warnings = []
    fw = summary['firmware']
    if not fw:
        warnings.append('sem resumo do firmware')
    elif 'amostras' not in fw or int(fw['amostras']) != summary['linhas_csv']:
        warnings.append('contagem de linhas diverge ou ausente')
    if summary['formato'] == 2 and 'slots_totais' not in fw:
        warnings.append('slots_totais ausente')
    for key in ('slots_perdidos', 'linhas_descartadas', 'invalidas'):
        if int(fw.get(key, 0)):
            warnings.append(f'{key}={fw[key]}')
    for key in ('lacunas_seq_antes_e_entre_linhas', 'lacunas_seq_finais', 'duplicados_seq',
                'seq_fora_de_ordem', 't_us_nao_crescente', 'valid_0_no_csv',
                'valid_incoerente_com_mv', 'linhas_malformadas'):
        if summary[key]:
            warnings.append(f'{key}={summary[key]}')
    if summary['linhas_csv'] < 200:
        warnings.append('menos de 200 amostras')
    return warnings


class Recording:
    """Uma gravacao com CSV intacto, log e manifesto. Chamada sob lock."""
    def __init__(self, prefix, person, label, notes, meta, header, start):
        self.prefix = Path(prefix)
        self.integrity = Integrity(header)
        self.manifest = {'pessoa': person, 'classe': label, 'notas': notes,
                         'calibracao': meta, 'eventos': [], 'perdas': None,
                         'completa': False, 'formato_csv': self.integrity.version,
                         'relogio_eventos': 'ESP32 no processamento do comando; latencia humana e serie nao medida'}
        self.csv_path = self.prefix.with_suffix('.csv')
        self.log_path = self.prefix.with_suffix('.log')
        self.json_path = self.prefix.with_suffix('.json')
        if any(p.exists() for p in (self.csv_path, self.log_path, self.json_path)):
            raise FileExistsError(self.prefix)
        self.csv = self.csv_path.open('x', encoding='utf-8', newline='')
        try:
            self.log = self.log_path.open('x', encoding='utf-8')
        except Exception:
            self.csv.close()
            raise
        self.csv.write(header + '\n')
        self.log.write(start + '\n')
        self.closed = False

    def add_row(self, line):
        try:
            self.integrity.add(line)
        except (ValueError, OverflowError, csv.Error) as exc:
            self.integrity.bad_rows += 1
            self.log.write(f'# linha inesperada: {line} ({exc})\n')
            return
        self.csv.write(line + '\n')

    def request_marker(self):
        marker = {'id': len(self.manifest['eventos']) + 1, 'confirmado': False,
                  't_us': None, 'seq_ref': None}
        self.manifest['eventos'].append(marker)
        return marker['id']

    def confirm_marker(self, line):
        values = dict(KV.findall(line))
        try:
            ident, timestamp, seq = int(values['id']), int(values['t_us']), int(values['seq_ref'])
            marker = next(e for e in self.manifest['eventos'] if e['id'] == ident)
        except (KeyError, ValueError, StopIteration):
            self.log.write('# evento inesperado: ' + line + '\n')
            return
        marker.update(confirmado=True, t_us=timestamp, seq_ref=seq if seq >= 0 else None)
        self.log.write(line + '\n')
        print(f"Marcador {ident}: t_us={timestamp}, seq_ref={marker['seq_ref']}", flush=True)

    def finish(self, line=None):
        if self.closed:
            return
        fw = dict(KV.findall(line)) if line else {}
        summary = self.integrity.summary(fw)
        warnings = avaliar_captura(summary)
        if any(not e['confirmado'] for e in self.manifest['eventos']):
            warnings.append('marcador(es) sem confirmacao da placa')
        if self.integrity.version == 2 and not all(k in self.manifest['calibracao'] for k in ('firmware', 'fs_hz', 'zero_mV', 'sens_mV_g', 'calibracao')):
            warnings.append('metadados de calibracao incompletos')
        self.manifest.update(perdas=summary, avisos=warnings, completa=bool(line))
        if line:
            self.log.write(line + '\n')
        self.log.write('# ' + ('[AVISO] ' + '; '.join(warnings) if warnings else '[OK] sem perdas reportadas') + '\n')
        self.csv.close()
        self.log.close()
        with self.json_path.open('x', encoding='utf-8') as f:
            json.dump(self.manifest, f, ensure_ascii=False, indent=2)
        self.closed = True
        print(json.dumps({'ficheiro': self.csv_path.name, 'perdas': summary, 'avisos': warnings}, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', required=True)
    parser.add_argument('--classe', choices=CLASSES, required=True)
    parser.add_argument('--pessoa', required=True)
    parser.add_argument('--notas', default='')
    parser.add_argument('--destino', type=Path,
                        default=Path(__file__).resolve().parents[1] / 'datasets' / 'v2',
                        help='Pasta local de dados (por omissao: firmware/ml/datasets/v2)')
    args = parser.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9-]+', args.pessoa):
        parser.error('pessoa: usar apenas letras, numeros e hifen')
    import serial
    out = Path(args.destino)
    out.mkdir(parents=True, exist_ok=True)
    ser = serial.Serial(args.port, 115200, timeout=0.2)
    print('A aguardar arranque; comandos: cal, status, start, stop; durante captura Enter ou mark marca evento.', flush=True)
    time.sleep(2)
    lock = threading.Lock()
    stop_event = threading.Event()
    state = {'recording': None, 'prefix': None, 'pending': [], 'meta': {}, 'failed': False}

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
                    rec = state['recording']
                    if line.startswith('# META '):
                        try:
                            state['meta'] = parse_meta(line)
                        except ValueError as exc:
                            state['meta'] = {}
                            print(f'Metadados invalidos: {exc}', file=sys.stderr, flush=True)
                        print(line, flush=True)
                    elif line.startswith('# inicio '):
                        stamp = dt.datetime.now().strftime('%Y%m%d_%H%M%S')
                        state['prefix'] = out / f'{args.classe}__{args.pessoa}__{stamp}'
                        state['pending'] = [line]
                    elif state['prefix'] and not rec and not line.startswith('#'):
                        try:
                            rec = Recording(state['prefix'], args.pessoa, args.classe, args.notas,
                                            dict(state['meta']), line, '\n'.join(state['pending']))
                        except (ValueError, FileExistsError) as exc:
                            print(f'Erro ao iniciar gravacao: {exc}; envie stop', file=sys.stderr, flush=True)
                            state['prefix'] = None
                            state['failed'] = True
                            continue
                        state['recording'] = rec
                        print(f'Gravando {rec.csv_path}', flush=True)
                    elif rec and line.startswith('# EVENT '):
                        rec.confirm_marker(line)
                    elif rec and line.startswith('# fim '):
                        rec.finish(line)
                        state.update(recording=None, prefix=None, pending=[])
                    elif rec and line.startswith('#'):
                        rec.log.write(line + '\n')
                    elif rec:
                        rec.add_row(line)
                    else:
                        print(line, flush=True)
        except (OSError, serial.SerialException) as exc:
            if not stop_event.is_set():
                print(f'Erro de leitura/gravação: {exc}', file=sys.stderr, flush=True)
                state['failed'] = True
                ser.close()

    thread = threading.Thread(target=reader, daemon=True)
    thread.start()
    try:
        for command in sys.stdin:
            if not ser.is_open:
                break
            command = command.strip()
            with lock:
                rec = state['recording']
                if rec and command in ('', 'mark'):
                    if rec.integrity.version != 2:
                        print('Marcadores nao disponiveis no firmware antigo.', flush=True)
                        continue
                    ident = rec.request_marker()
                    command = f'mark {ident}'
                elif not command:
                    continue
                ser.write((command + '\n').encode())
    except (KeyboardInterrupt, serial.SerialException):
        pass
    finally:
        with lock:
            recording = state['recording'] is not None
        if ser.is_open and recording:
            ser.write(b'stop\n')
            ser.flush()
            for _ in range(10):
                time.sleep(0.1)
                with lock:
                    if state['recording'] is None:
                        break
        stop_event.set()
        thread.join(timeout=1)
        if ser.is_open:
            ser.close()
        with lock:
            if state['recording']:
                state['recording'].finish()
    return int(state['failed'])


if __name__ == '__main__':
    sys.exit(main())
