(module
  ;; Small deterministic reranker. Neural relevance is computed in TypeScript;
  ;; this WASM stage adds user-controlled novelty/freshness/diversity signals.
  (func (export "score")
    (param $relevance f32)
    (param $novelty f32)
    (param $freshness f32)
    (param $diversity f32)
    (param $novelty_weight f32)
    (param $freshness_weight f32)
    (param $diversity_weight f32)
    (result f32)
    local.get $relevance
    local.get $novelty
    local.get $novelty_weight
    f32.mul
    f32.add
    local.get $freshness
    local.get $freshness_weight
    f32.mul
    f32.add
    local.get $diversity
    local.get $diversity_weight
    f32.mul
    f32.add
  )
)
