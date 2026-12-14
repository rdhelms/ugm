# Runs one cartridge on Sim2600's console (github.com/gregjames/Sim2600, MIT, with tia-fpga's MIT patches
# sim2600-py3 and sim2600-phi2 applied) from power-on, and writes what was on the TIA's pins after each half colour
# clock: one record a line, in the format of tia-fpga's traces (checks/tia-sim2600.ts says what the fields are).
#
# Usage: python3 -I sim2600-console.py SIM2600_DIR CARTRIDGE COUNT OUT [T:PAD:LEVEL ...]
#
# Each T:PAD:LEVEL sets the TIA's input pad I<PAD> (0 to 5) pulled high (LEVEL 1) or low (LEVEL 0) before half clock
# T (0 the first) and from then on; Sim2600's console itself pulls every input pad high and holds it there. The
# console's own commentary, which it prints on every write, goes nowhere.

import os
import sys


def main():
    sim2600, cartridge, count, out = sys.argv[1], os.path.abspath(sys.argv[2]), int(sys.argv[3]), os.path.abspath(sys.argv[4])
    changes = {}
    for arg in sys.argv[5:]:
        t, pad, level = (int(x) for x in arg.split(':'))
        # Before half clock 10 the console pulls every pad high itself, over what is set here.
        assert t >= 10 and 0 <= pad < 6 and level in (0, 1), arg
        changes.setdefault(t, []).append((pad, level))
    # Sim2600 imports its modules, and opens its netlists, from its own directory.
    sys.path.insert(0, os.path.abspath(sim2600))
    os.chdir(sim2600)
    talk = sys.stdout
    sys.stdout = open(os.devnull, 'w')
    from sim2600Console import Sim2600Console
    console = Sim2600Console(cartridge)
    tia = console.simTIA
    cpu = console.sim6507
    # The one change to Sim2600's console. It puts a read's byte on the 6507's data pads (readMemory) when the 6507
    # shows the cycle's address, at Φ2's rise, before the TIA has seen that address, so that D7 and D6 of a read of
    # the TIA are what the TIA drove in the cycle before. The 6507 takes the byte when Φ2 falls (its CLK0 falls),
    # so here the byte is put on its pads again just before that, with D7 and D6 as the TIA then drives them.
    recalc = cpu.recalcWire

    def recalc_clk0(wire):
        if wire == cpu.padIndCLK0 and cpu.isLow(cpu.padIndCLK0) and cpu.isHigh(cpu.padIndRW):
            console.readMemory(cpu.getAddressBusValue())
        recalc(wire)

    cpu.recalcWire = recalc_clk0

    w = tia.getWireIndex
    sync_low, blk_low = w('SYNC_lowCtrl'), w('BL_lowCtrl')
    # Sim2600's AU1_* taps follow AUDV0 and its AU0_* taps AUDV1; each list is the least significant tap first.
    au0 = [w('AU1_30k'), w('AU1_15k'), w('AU1_7.5k'), w('AU1_3.75k')]
    au1 = [w('AU0_30k'), w('AU0_15k'), w('AU0_7.5k'), w('AU0_3.75k')]

    def bits(wires):
        return sum(1 << i for i, x in enumerate(wires) if tia.isHigh(x))

    def high(x):
        return 1 if tia.isHigh(x) else 0

    lines = []
    for t in range(count):
        if t in changes:
            for pad, level in changes[t]:
                tia.setPulled(tia.inputPads[pad], level == 1)
            tia.recalcWireList(tia.inputPads)
        console.advanceOneHalfClock()
        dbdrv = (high(tia.indDB7_drvHi) << 3) | (high(tia.indDB7_drvLo) << 2) | (high(tia.indDB6_drvHi) << 1) | high(tia.indDB6_drvLo)
        fields = [
            high(tia.padIndCLK0), high(tia.padIndCLK2), high(tia.padIndRW), high(tia.padIndCS0), high(tia.padIndCS3),
            bits(tia.addressBusPads), bits(tia.dataBusPads), bits(tia.inputPads),
            high(tia.padIndPH0), high(tia.indRDY_lowCtrl), high(sync_low), tia.get3BitLuminance(), tia.get4BitColor(),
            high(blk_low), bits(au0), bits(au1), dbdrv,
        ]
        lines.append(' '.join('%x' % x for x in fields))
    with open(out, 'w', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')
    sys.stdout = talk


if __name__ == '__main__':
    main()
