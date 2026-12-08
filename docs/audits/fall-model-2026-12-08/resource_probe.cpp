// Compile-only probe for the ESP32 toolchain; never linked into the wearable.
#include "fall_features.h"
#include "fall_model.h"

static_assert(sizeof(FallNode) == 12, "Recalculate model footprint for this ABI");
static_assert(sizeof(FALL_NODES) == 3144, "Audited model changed");
static_assert(sizeof(TREE_OFFSET) == 240, "Audited offsets changed");

extern "C" float audit_infer(const float (*w)[3]) {
  float features[N_FEATURES];
  computeFeatures(w, features);
  return fallPredict(features);
}
