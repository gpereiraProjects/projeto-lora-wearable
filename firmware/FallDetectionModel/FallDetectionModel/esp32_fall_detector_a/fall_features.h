// Cálculo das 19 features. Tem de ser IGUAL a features() do fall_detector.py
#pragma once
#include <math.h>
#include <stdint.h>

#define FS 100                // Hz
#define WIN 200               // janela de 2 s
#define N_FEATURES 19
#define FALL_PEAK_G 2.0f      // pico mínimo para correr o modelo

// w: WIN amostras [x,y,z] em g, da mais antiga para a mais recente
// f: vetor de saída com N_FEATURES valores
static inline void computeFeatures(const float (*w)[3], float *f) {
  float mag[WIN];
  float sumMag = 0, mn = 1e9f, mx = -1e9f;
  float mean3[3] = {0, 0, 0};
  int peak = 0;

  for (int i = 0; i < WIN; i++) {
    float x = w[i][0], y = w[i][1], z = w[i][2];
    float m = sqrtf(x * x + y * y + z * z);
    mag[i] = m;
    sumMag += m;
    if (m > mx) { mx = m; peak = i; }   // primeira ocorrência, como np.argmax
    if (m < mn) mn = m;
    mean3[0] += x; mean3[1] += y; mean3[2] += z;
  }
  float meanMag = sumMag / WIN;
  for (int k = 0; k < 3; k++) mean3[k] /= WIN;

  // desvios-padrão (populacionais, como np.std)
  float varMag = 0, var3[3] = {0, 0, 0};
  for (int i = 0; i < WIN; i++) {
    float d = mag[i] - meanMag;
    varMag += d * d;
    for (int k = 0; k < 3; k++) {
      float dk = w[i][k] - mean3[k];
      var3[k] += dk * dk;
    }
  }
  float stdMag = sqrtf(varMag / WIN);

  // mínimo antes do pico (inclui o pico)
  float beforeMin = 1e9f;
  for (int i = 0; i <= peak; i++) if (mag[i] < beforeMin) beforeMin = mag[i];

  // jerk
  float jerkMax = 0, jerkSum = 0;
  for (int i = 0; i < WIN - 1; i++) {
    float j = fabsf(mag[i + 1] - mag[i]) * FS;
    if (j > jerkMax) jerkMax = j;
    jerkSum += j;
  }
  float jerkMean = jerkSum / (WIN - 1);

  // depois do pico (a partir de peak + FS/4)
  int start = peak + FS / 4;
  if (start > WIN - 1) start = WIN - 1;
  int nAfter = WIN - start;
  float afterMean = 0, postStd = 0;
  for (int i = start; i < WIN; i++) afterMean += mag[i];
  afterMean /= nAfter;
  if (nAfter > 5) {
    float v = 0;
    for (int i = start; i < WIN; i++) { float d = mag[i] - afterMean; v += d * d; }
    postStd = sqrtf(v / nAfter);
  }

  // orientação no fim da janela (últimos FS/2 = 50 amostras)
  float last3[3] = {0, 0, 0};
  for (int i = WIN - FS / 2; i < WIN; i++)
    for (int k = 0; k < 3; k++) last3[k] += w[i][k];
  for (int k = 0; k < 3; k++) last3[k] /= (FS / 2);

  f[0] = meanMag;  f[1] = stdMag;  f[2] = mx;  f[3] = mn;  f[4] = mx - mn;
  f[5] = beforeMin;
  f[6] = jerkMax;  f[7] = jerkMean;
  f[8] = postStd;  f[9] = afterMean;
  f[10] = mean3[0]; f[11] = mean3[1]; f[12] = mean3[2];
  f[13] = sqrtf(var3[0] / WIN); f[14] = sqrtf(var3[1] / WIN); f[15] = sqrtf(var3[2] / WIN);
  f[16] = last3[0]; f[17] = last3[1]; f[18] = last3[2];
}
