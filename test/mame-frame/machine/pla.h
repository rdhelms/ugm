// In place of MAME's machine/pla.h: a logic array whose outputs the driver gives, or else are 0. UGM's own work (MIT OR Apache-2.0).
#pragma once

struct pla_device {
  enum class FMT { BERKELEY };
  std::function<u32(u32 inputs)> outputs;
  u32 read(u32 inputs) const { return outputs ? outputs(inputs) : 0; }
  pla_device &set_format(FMT) { return *this; }
  pla_device &set_num_outputs(int) { return *this; }
  pla_device &set_num_terms(int) { return *this; }
};
template <typename... T> pla_device &PLA(T &&...) { static pla_device p; return p; }
