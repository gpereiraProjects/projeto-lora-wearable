import unittest
import numpy as np
import experimentar_v21 as v
class V21Test(unittest.TestCase):
 def test_rotacao_e_precisao(self):
  rng=np.random.default_rng(42); rot=np.array([[0,-1,0],[1,0,0],[0,0,1]],dtype=np.float32)
  for n in (200,300):
   w=rng.normal(size=(n,3)).astype(np.float32); a,p=v.features(w);b,q=v.features(w@rot)
   self.assertEqual(p,q);self.assertEqual(a.dtype,np.float32);np.testing.assert_allclose(a,b,rtol=2e-5,atol=2e-5)
 def test_estatico_guardas(self):
  for n,lo,hi in [(200,55,140),(300,80,200)]:
   w=np.tile(np.array([[1.,0.,0.]],dtype=np.float32),(n,1));w[lo]=[2.5,0,0]; f,p=v.features(w)
   self.assertEqual(p,lo);self.assertAlmostEqual(f[8],1);self.assertAlmostEqual(f[9],1);self.assertAlmostEqual(f[10],1)
   self.assertFalse(v.candidate((0,0,0,f,lo-1),n));self.assertTrue(v.candidate((0,0,0,f,lo),n));self.assertTrue(v.candidate((0,0,0,f,hi),n));self.assertFalse(v.candidate((0,0,0,f,hi+1),n))
 def test_uma_janela_nao_conta_como_negativo_rejeitado(self):
  f=np.ones(18,dtype=np.float32);f[2]=2.5
  wins=[(0,0,1990000,f,80)]
  records=[{'name':'x','label':'table_place','person':'P3','notes':'','duration':2.,'times':np.arange(200)*10000}]
  self.assertEqual(v.evaluate({0:.1},{0},records,wins,200,.5),[])
if __name__=='__main__':unittest.main()
