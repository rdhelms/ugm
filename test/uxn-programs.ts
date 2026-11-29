// Varvara programs written for this project's tests, as Uxn machine code.

// Each instruction or literal as its bytes. LIT2 v: a0 hi lo; LIT b: 80 b; DEO 17, DEO2 37, DEI 16, DEI2 36,
// AND 1c, ORA 1d, JCI 20 hi lo (jumps by the offset when the byte it takes is not 0), BRK 00.
const lit2 = (v: number) => [0xa0, v >> 8, v & 0xff];
const lit = (v: number) => [0x80, v];
const DEO = 0x17;
const DEO2 = 0x37;
const DEI = 0x16;
const DEI2 = 0x36;
const BRK = 0x00;

// A program that sets its colours to black, red, green and blue (the system's r, g and b ports, one digit for each
// colour), sets the screen to 64 x 48 pixels, draws a pixel in green wherever the mouse is moved with a button held,
// and, for each key typed, fills the screen's background with the colour of the key's two lowest bits ("a" red,
// "b" green, "c" blue; a change of the controller's buttons, with no key, black).
export function paintProgram(): Uint8Array {
  const reset = (mouse: number, controller: number) => [
    ...lit2(0x0f00), ...lit(0x08), DEO2,
    ...lit2(0x00f0), ...lit(0x0a), DEO2,
    ...lit2(0x000f), ...lit(0x0c), DEO2,
    ...lit2(64), ...lit(0x22), DEO2,
    ...lit2(48), ...lit(0x24), DEO2,
    ...lit2(mouse), ...lit(0x90), DEO2,
    ...lit2(controller), ...lit(0x80), DEO2,
    BRK,
  ];
  const mouse = [
    ...lit(0x96), DEI, 0x20, 0x00, 0x01, BRK, // the mouse's state: no button held, nothing to do
    ...lit(0x92), DEI2, ...lit(0x28), DEO2, // its x to the screen's x
    ...lit(0x94), DEI2, ...lit(0x2a), DEO2, // its y to the screen's y
    ...lit(0x02), ...lit(0x2e), DEO, // a pixel of colour 2
    BRK,
  ];
  const controller = [
    ...lit2(0), ...lit(0x28), DEO2,
    ...lit2(0), ...lit(0x2a), DEO2,
    ...lit(0x83), DEI, ...lit(0x03), 0x1c, ...lit(0x80), 0x1d, ...lit(0x2e), DEO, // fill from (0, 0) in key & 3
    BRK,
  ];
  const at = 0x100 + reset(0, 0).length;
  return Uint8Array.from([...reset(at, at + mouse.length), ...mouse, ...controller]);
}
