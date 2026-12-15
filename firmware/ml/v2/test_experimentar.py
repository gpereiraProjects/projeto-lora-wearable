import unittest
import numpy as np
import experimentar as exp

class FeaturesPhysicsTest(unittest.TestCase):
    def test_invariancia_rotacao_e_unidades(self):
        rng=np.random.default_rng(42)
        w=rng.normal(size=(200,3)).astype(np.float32)
        rot=np.array([[0,-1,0],[1,0,0],[0,0,1]],dtype=np.float32)
        f,p=exp.features_physical(w); fr,pr=exp.features_physical(w@rot)
        self.assertEqual(p,pr)
        np.testing.assert_allclose(f,fr,atol=2e-5,rtol=2e-5)
        self.assertEqual(f.dtype,np.float32)
        self.assertEqual(len(f),len(exp.FISICA))
    def test_limites_intervalos_inclusivos_e_cos_zero(self):
        w=np.zeros((200,3),dtype=np.float32); w[100]=[2,0,0]
        f,p=exp.features_physical(w)
        self.assertEqual(p,100)
        self.assertEqual(f[8],0)
        self.assertEqual(f[10],40) # [60..100], pico excluido pelo limiar
        self.assertEqual(f[11],1)
        self.assertAlmostEqual(f[12],1.,places=6) # 31 amostras: todas (m-1)^2=1
        self.assertEqual(f[15],0)
    def test_janela_invalida(self):
        with self.assertRaises(ValueError):exp.features_physical(np.zeros((199,3)))
    def test_guardas(self):
        w=(0,0,0,np.array([0,0,2.1]),None,24)
        self.assertTrue(exp.candidate(w,'V1'));self.assertFalse(exp.candidate(w,'V2'))
        self.assertTrue(exp.candidate((*w[:5],25),'V2'))
        self.assertTrue(exp.candidate((*w[:5],145),'V2'))
        self.assertFalse(exp.candidate((*w[:5],146),'V2'))
    def test_confirmacao_exige_janelas_consecutivas(self):
        records=[{'name':'f.csv','label':'fall','person':'p','duration':10,'times':np.arange(1000,dtype=np.int64)*10000}]
        feat=np.array([0,0,2.1],dtype=np.float32)
        phys=np.zeros(17,dtype=np.float32)
        wins=[(0,0,1990000,feat,phys,100),(0,25,2240000,feat,phys,100),
              (0,50,2490000,feat,phys,100),(0,75,2740000,feat,phys,100)]
        scores={0:.9,1:.1,2:.9,3:.1}
        self.assertTrue(exp.evaluate(scores,{0},records,wins,'V1',.8,1)[0]['detected'])
        self.assertFalse(exp.evaluate(scores,{0},records,wins,'V1',.8,2)[0]['detected'])
        scores[3]=.9
        self.assertTrue(exp.evaluate(scores,{0},records,wins,'V1',.8,2)[0]['detected'])
    def test_saude_diario_desvio_isolado_ou_persistente(self):
        normal=np.tile(np.array([[1.,0.,0.]],dtype=np.float32),(50,1))
        desvio=np.tile(np.array([[1.2,0.,0.]],dtype=np.float32),(50,1))
        def rec(values): return [{'label':'daily_continuous','name':'d.csv','values':values}]
        resultado=exp.verificar_diario(rec(np.concatenate([normal,desvio,normal])))
        self.assertEqual(len(resultado['outside']),1)
        with self.assertRaises(ValueError):
            exp.verificar_diario(rec(np.concatenate([normal,desvio,desvio])))

class ParticipantAliasesTest(unittest.TestCase):
    def test_neutral_names_keep_acronyms_and_words(self):
        aliases={'local-a':'P1','local-b':'P2','local-c':'P3'}
        self.assertEqual(exp.neutral_participant_text('fall__local-a__20261212.csv',aliases),
                         'fall__P1__20261212.csv')
        self.assertEqual(exp.neutral_participant_text('GUI guia guias',aliases),'GUI guia guias')

    def test_private_map_accepts_only_neutral_codes(self):
        import json, tempfile
        from pathlib import Path
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory); path=root/'firmware/ml/datasets/participant_aliases.local.json'
            path.parent.mkdir(parents=True)
            with patch.object(exp,'ROOT',root):
                self.assertEqual(exp.load_participant_aliases(),{})
                path.write_text(json.dumps({'local-a':'P1'}),encoding='utf-8')
                self.assertEqual(exp.load_participant_aliases(),{'local-a':'P1'})
                path.write_text(json.dumps({'local-a':'P4'}),encoding='utf-8')
                with self.assertRaises(ValueError):exp.load_participant_aliases()

if __name__=='__main__': unittest.main()
