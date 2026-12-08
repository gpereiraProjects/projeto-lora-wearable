// Host-only audit. Compiles the original headers without changing them.
#include <cstdio>
#include <cstring>
#include "fall_features.h"
#include "fall_model.h"

int main(int argc, char **argv) {
  if (argc == 2 && !std::strcmp(argv[1], "--sizes")) {
    std::printf("%zu %zu %zu %zu\n", sizeof(FallNode), sizeof(FALL_NODES),
                sizeof(TREE_OFFSET), sizeof(FALL_NODES) / sizeof(FallNode));
    return 0;
  }
  if (argc != 3) return 2;
  FILE *in = std::fopen(argv[1], "rb"), *out = std::fopen(argv[2], "wb");
  if (!in || !out) return 3;
  float w[WIN][3], py[N_FEATURES], result[N_FEATURES + 2];
  while (std::fread(w, sizeof(w), 1, in) == 1) {
    if (std::fread(py, sizeof(py), 1, in) != 1) return 4;
    computeFeatures(w, result);
    result[N_FEATURES] = fallPredict(result);
    result[N_FEATURES + 1] = fallPredict(py);
    if (std::fwrite(result, sizeof(result), 1, out) != 1) return 5;
  }
  std::fclose(in);
  return std::fclose(out) ? 6 : 0;
}
