import json
from pathlib import Path
import tempfile
import unittest
import recolher

H = 't_us,seq,valid,mv_x,mv_y,mv_z,ax,ay,az'

class RecolhaTest(unittest.TestCase):
    def test_colunas_reordenadas_perdas_e_validade(self):
        x = recolher.Integrity('seq,t_us,valid,mv_x,mv_y,mv_z,az,ax,ay')
        x.add('0,10000,1,1600,1700,1800,0.3,0.1,0.2')
        x.add('2,30000,0,50,1700,1800,0.3,0.1,0.2')
        x.add('2,30000,1,1600,1700,1800,0.3,0.1,0.2')
        x.add('1,25000,1,1600,1700,1800,0.3,0.1,0.2')
        s = x.summary({'slots_totais': '4'})
        self.assertEqual((s['lacunas_seq_antes_e_entre_linhas'], s['duplicados_seq'], s['seq_fora_de_ordem']), (0, 1, 1))
        self.assertEqual((s['t_us_nao_crescente'], s['valid_0_no_csv']), (2, 1))
        self.assertEqual(s['lacunas_seq_finais'], 1)
        self.assertTrue(recolher.avaliar_captura(s))
        x.add('0,40000,1,1600,1700,1800,0.3,0.1,0.2')
        self.assertEqual(x.duplicates, 2)  # duplicado nao consecutivo
        self.assertEqual(x.gaps, 0)  # o slot 1 chegou fora de ordem

    def test_metadata(self):
        meta = recolher.parse_meta('# META firmware=adxl335-csv-v2 fs_hz=100 calibracao=medida zero_mV=1,2,3 sens_mV_g=4,5,6')
        self.assertEqual(meta['zero_mV'], [1.0, 2.0, 3.0])
        self.assertEqual(meta['sens_mV_g'], [4.0, 5.0, 6.0])
        self.assertEqual(meta['fs_hz'], 100)
        with self.assertRaises(ValueError):
            recolher.parse_meta('# META zero_mV=1,2')

    def test_manifesto_e_marcadores(self):
        with tempfile.TemporaryDirectory() as td:
            prefix = Path(td) / 'table_place__p01__20261212_101010'
            rec = recolher.Recording(prefix, 'p01', 'table_place', 'ensaio', {'calibracao': 'medida'}, H, '# inicio')
            rec.add_row('10000,0,1,1600,1700,1800,0.1000,0.2000,0.3000')
            self.assertEqual(rec.request_marker(), 1)
            rec.confirm_marker('# EVENT id=1 t_us=15300 seq_ref=0')
            rec.add_row('30000,2,1,1600,1700,1800,0.1000,0.2000,0.3000')
            rec.finish('# fim amostras=2 slots_perdidos=1 linhas_descartadas=0 invalidas=0 slots_totais=4')
            data = json.loads(prefix.with_suffix('.json').read_text(encoding='utf-8'))
            self.assertEqual((data['pessoa'], data['classe'], data['calibracao']['calibracao']), ('p01', 'table_place', 'medida'))
            self.assertEqual((data['eventos'][0]['t_us'], data['eventos'][0]['seq_ref']), (15300, 0))
            self.assertEqual((data['perdas']['lacunas_seq_antes_e_entre_linhas'], data['perdas']['lacunas_seq_finais']), (1, 1))
            self.assertTrue(data['avisos'])

    def test_legado_e_incompleto(self):
        x = recolher.Integrity('ax,ay,az')
        x.add('0.0000,0.1000,1.0000')
        self.assertEqual(x.version, 1)
        self.assertIsNone(x.summary({})['lacunas_seq_antes_e_entre_linhas'])
        with self.assertRaises(ValueError):
            recolher.parse_header('ax,ax,az')
        with tempfile.TemporaryDirectory() as td:
            rec = recolher.Recording(Path(td)/'fall__p01__20261212_101010', 'p01', 'fall', '', {}, H, '# inicio')
            rec.request_marker(); rec.finish()
            self.assertFalse(rec.manifest['completa'])
            self.assertFalse(rec.manifest['eventos'][0]['confirmado'])

    def test_classes(self):
        for name in ('table_rest', 'table_place', 'lie_down', 'wear_handle', 'sit_hard', 'daily_continuous'):
            self.assertIn(name, recolher.CLASSES)
        self.assertNotIn('typo', recolher.CLASSES)

if __name__ == '__main__':
    unittest.main()
