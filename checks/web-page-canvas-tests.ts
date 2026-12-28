// The tests of checks/web-page-canvas.ts: every page below html/canvas/element of the web platform tests that has a test of testharness.js,
// without its .html, one on a line below the line with its directory and a slash. After a colon come the files that it names, beside
// those that most of the tests name (OF_MOST); a file without a slash is in the directory of the test.

export const OF_MOST = ['html/canvas/resources/canvas-tests.js', 'html/canvas/resources/canvas-tests.css', 'images/yellow.png', 'images/red.png'];

type Test = { directory: string; name: string; files: string[] };

export const TESTS = ((): Test[] => {
  const out: Test[] = [];
  let directory = '';
  for (const line of `
./
2d.conformance.requirements.basics
2d.conformance.requirements.delete
2d.conformance.requirements.drawings
2d.conformance.requirements.missingargs
2d.text-root-font-relative-units
canvas-context/
2d.canvas.context.exists
2d.canvas.context.extraargs.cache
2d.canvas.context.extraargs.create
2d.canvas.context.invalid.args
2d.canvas.context.prototype
2d.canvas.context.shared: images/green-100x50.png
2d.canvas.context.type.exists
2d.canvas.context.type.extend: images/green-100x50.png
2d.canvas.context.type.prototype
2d.canvas.context.type.replace: images/green-100x50.png
2d.canvas.context.unique
canvas-host/
2d.canvas.host.initial.color
2d.canvas.host.initial.reset.2dstate
2d.canvas.host.initial.reset.clip
2d.canvas.host.initial.reset.different
2d.canvas.host.initial.reset.gradient
2d.canvas.host.initial.reset.path
2d.canvas.host.initial.reset.pattern
2d.canvas.host.initial.reset.same
2d.canvas.host.initial.reset.transform
2d.canvas.host.readonly
2d.canvas.host.reference
2d.canvas.host.size.attributes.default
2d.canvas.host.size.attributes.idl
2d.canvas.host.size.attributes.idl.set.zero
2d.canvas.host.size.attributes.parse.decimal: 2d.canvas.host.size.attributes.parse.decimal.png
2d.canvas.host.size.attributes.parse.em: 2d.canvas.host.size.attributes.parse.em.png
2d.canvas.host.size.attributes.parse.empty: 2d.canvas.host.size.attributes.parse.empty.png
2d.canvas.host.size.attributes.parse.exp: 2d.canvas.host.size.attributes.parse.exp.png
2d.canvas.host.size.attributes.parse.hex
2d.canvas.host.size.attributes.parse.junk: 2d.canvas.host.size.attributes.parse.junk.png
2d.canvas.host.size.attributes.parse.minus: 2d.canvas.host.size.attributes.parse.minus.png
2d.canvas.host.size.attributes.parse.octal: 2d.canvas.host.size.attributes.parse.octal.png
2d.canvas.host.size.attributes.parse.onlyspace: 2d.canvas.host.size.attributes.parse.onlyspace.png
2d.canvas.host.size.attributes.parse.percent: 2d.canvas.host.size.attributes.parse.percent.png
2d.canvas.host.size.attributes.parse.plus: 2d.canvas.host.size.attributes.parse.plus.png
2d.canvas.host.size.attributes.parse.space: 2d.canvas.host.size.attributes.parse.space.png
2d.canvas.host.size.attributes.parse.trailingjunk: 2d.canvas.host.size.attributes.parse.trailingjunk.png
2d.canvas.host.size.attributes.parse.whitespace: 2d.canvas.host.size.attributes.parse.whitespace.png
2d.canvas.host.size.attributes.parse.zero
2d.canvas.host.size.attributes.reflect.setcontent
2d.canvas.host.size.attributes.reflect.setidl
2d.canvas.host.size.attributes.reflect.setidlzero
2d.canvas.host.size.attributes.removed
2d.canvas.host.size.attributes.setAttribute.decimal: 2d.canvas.host.size.attributes.setAttribute.decimal.png
2d.canvas.host.size.attributes.setAttribute.em: 2d.canvas.host.size.attributes.setAttribute.em.png
2d.canvas.host.size.attributes.setAttribute.empty: 2d.canvas.host.size.attributes.setAttribute.empty.png
2d.canvas.host.size.attributes.setAttribute.exp: 2d.canvas.host.size.attributes.setAttribute.exp.png
2d.canvas.host.size.attributes.setAttribute.hex
2d.canvas.host.size.attributes.setAttribute.junk: 2d.canvas.host.size.attributes.setAttribute.junk.png
2d.canvas.host.size.attributes.setAttribute.minus: 2d.canvas.host.size.attributes.setAttribute.minus.png
2d.canvas.host.size.attributes.setAttribute.octal: 2d.canvas.host.size.attributes.setAttribute.octal.png
2d.canvas.host.size.attributes.setAttribute.onlyspace: 2d.canvas.host.size.attributes.setAttribute.onlyspace.png
2d.canvas.host.size.attributes.setAttribute.percent: 2d.canvas.host.size.attributes.setAttribute.percent.png
2d.canvas.host.size.attributes.setAttribute.plus: 2d.canvas.host.size.attributes.setAttribute.plus.png
2d.canvas.host.size.attributes.setAttribute.space: 2d.canvas.host.size.attributes.setAttribute.space.png
2d.canvas.host.size.attributes.setAttribute.trailingjunk: 2d.canvas.host.size.attributes.setAttribute.trailingjunk.png
2d.canvas.host.size.attributes.setAttribute.whitespace: 2d.canvas.host.size.attributes.setAttribute.whitespace.png
2d.canvas.host.size.attributes.setAttribute.zero
2d.canvas.host.size.invalid.attributes.idl
2d.canvas.host.size.large
2d.canvas.host.type.delete
2d.canvas.host.type.name
color-type/
2d.color.type.float16.clearRect
2d.color.type.float16.clip
2d.color.type.float16.createImageBitmap
2d.color.type.float16.drawImage.canvas
2d.color.type.float16.fillRect
2d.color.type.float16.globalAlpha
2d.color.type.float16.globalCompositeOperation
2d.color.type.float16.gradient
2d.color.type.float16.imageData.defaultPixelFormat
2d.color.type.float16.imageData.float16
2d.color.type.float16.imageData.serialize
2d.color.type.float16.imageData.unorm8
2d.color.type.float16.path.fill
2d.color.type.float16.path.stroke
2d.color.type.float16.path2d
2d.color.type.float16.pattern
2d.color.type.float16.reset
2d.color.type.float16.resize
2d.color.type.float16.shadow
2d.color.type.float16.strokeRect
2d.color.type.float16.text: fonts/CanvasTest.ttf
2d.color.type.float16.toneMapping.extended
2d.color.type.float16.transform
2d.color.type.u8p3.to.f16srgb.to.u8p3
2d.color.type.u8p3.to.u8srgb.to.u8p3
2d.color.type.u8srgb.to.f16p3.to.u8srgb
2d.color.type.u8srgb.to.u8p3.to.u8srgb
compositing/
2d.composite.canvas.clear: 2d.composite.canvas.clear.png | images/yellow75.png
2d.composite.canvas.copy: 2d.composite.canvas.copy.png | images/yellow75.png
2d.composite.canvas.destination-atop: 2d.composite.canvas.destination-atop.png | images/yellow75.png
2d.composite.canvas.destination-in: 2d.composite.canvas.destination-in.png | images/yellow75.png
2d.composite.canvas.destination-out: 2d.composite.canvas.destination-out.png | images/yellow75.png
2d.composite.canvas.destination-over: 2d.composite.canvas.destination-over.png | images/yellow75.png
2d.composite.canvas.lighter: 2d.composite.canvas.lighter.png | images/yellow75.png
2d.composite.canvas.source-atop: 2d.composite.canvas.source-atop.png | images/yellow75.png
2d.composite.canvas.source-in: 2d.composite.canvas.source-in.png | images/yellow75.png
2d.composite.canvas.source-out: 2d.composite.canvas.source-out.png | images/yellow75.png
2d.composite.canvas.source-over: 2d.composite.canvas.source-over.png | images/yellow75.png
2d.composite.canvas.xor: 2d.composite.canvas.xor.png | images/yellow75.png
2d.composite.clip.clear: images/green-100x50.png
2d.composite.clip.copy: images/green-100x50.png
2d.composite.clip.destination-atop: images/green-100x50.png
2d.composite.clip.destination-in: images/green-100x50.png
2d.composite.clip.destination-out: images/green-100x50.png
2d.composite.clip.destination-over: images/green-100x50.png
2d.composite.clip.lighter: images/green-100x50.png
2d.composite.clip.source-atop: images/green-100x50.png
2d.composite.clip.source-in: images/green-100x50.png
2d.composite.clip.source-out: images/green-100x50.png
2d.composite.clip.source-over: images/green-100x50.png
2d.composite.clip.xor: images/green-100x50.png
2d.composite.globalAlpha.canvas: images/green-100x50.png
2d.composite.globalAlpha.canvascopy: images/green-100x50.png
2d.composite.globalAlpha.canvaspattern: images/green-100x50.png
2d.composite.globalAlpha.default
2d.composite.globalAlpha.fill: images/green-100x50.png
2d.composite.globalAlpha.image: images/green-100x50.png
2d.composite.globalAlpha.imagepattern: images/green-100x50.png
2d.composite.globalAlpha.invalid
2d.composite.globalAlpha.range
2d.composite.image.clear: 2d.composite.image.clear.png | images/yellow75.png
2d.composite.image.copy: 2d.composite.image.copy.png | images/yellow75.png
2d.composite.image.destination-atop: 2d.composite.image.destination-atop.png | images/yellow75.png
2d.composite.image.destination-in: 2d.composite.image.destination-in.png | images/yellow75.png
2d.composite.image.destination-out: 2d.composite.image.destination-out.png | images/yellow75.png
2d.composite.image.destination-over: 2d.composite.image.destination-over.png | images/yellow75.png
2d.composite.image.lighter: 2d.composite.image.lighter.png | images/yellow75.png
2d.composite.image.source-atop: 2d.composite.image.source-atop.png | images/yellow75.png
2d.composite.image.source-in: 2d.composite.image.source-in.png | images/yellow75.png
2d.composite.image.source-out: 2d.composite.image.source-out.png | images/yellow75.png
2d.composite.image.source-over: 2d.composite.image.source-over.png | images/yellow75.png
2d.composite.image.xor: 2d.composite.image.xor.png | images/yellow75.png
2d.composite.operation.casesensitive
2d.composite.operation.clear
2d.composite.operation.darker
2d.composite.operation.default
2d.composite.operation.get
2d.composite.operation.highlight
2d.composite.operation.nullsuffix
2d.composite.operation.over
2d.composite.operation.unrecognised
2d.composite.solid.clear: 2d.composite.solid.clear.png
2d.composite.solid.copy: 2d.composite.solid.copy.png
2d.composite.solid.destination-atop: 2d.composite.solid.destination-atop.png
2d.composite.solid.destination-in: 2d.composite.solid.destination-in.png
2d.composite.solid.destination-out: 2d.composite.solid.destination-out.png
2d.composite.solid.destination-over: 2d.composite.solid.destination-over.png
2d.composite.solid.lighter: 2d.composite.solid.lighter.png
2d.composite.solid.source-atop: 2d.composite.solid.source-atop.png
2d.composite.solid.source-in: 2d.composite.solid.source-in.png
2d.composite.solid.source-out: 2d.composite.solid.source-out.png
2d.composite.solid.source-over: 2d.composite.solid.source-over.png
2d.composite.solid.xor: 2d.composite.solid.xor.png
2d.composite.transparent.clear: 2d.composite.transparent.clear.png
2d.composite.transparent.copy: 2d.composite.transparent.copy.png
2d.composite.transparent.destination-atop: 2d.composite.transparent.destination-atop.png
2d.composite.transparent.destination-in: 2d.composite.transparent.destination-in.png
2d.composite.transparent.destination-out: 2d.composite.transparent.destination-out.png
2d.composite.transparent.destination-over: 2d.composite.transparent.destination-over.png
2d.composite.transparent.lighter: 2d.composite.transparent.lighter.png
2d.composite.transparent.source-atop: 2d.composite.transparent.source-atop.png
2d.composite.transparent.source-in: 2d.composite.transparent.source-in.png
2d.composite.transparent.source-out: 2d.composite.transparent.source-out.png
2d.composite.transparent.source-over: 2d.composite.transparent.source-over.png
2d.composite.transparent.xor: 2d.composite.transparent.xor.png
2d.composite.uncovered.fill.copy: 2d.composite.uncovered.fill.copy.png
2d.composite.uncovered.fill.destination-atop: 2d.composite.uncovered.fill.destination-atop.png
2d.composite.uncovered.fill.destination-in: 2d.composite.uncovered.fill.destination-in.png
2d.composite.uncovered.fill.source-in: 2d.composite.uncovered.fill.source-in.png
2d.composite.uncovered.fill.source-out: 2d.composite.uncovered.fill.source-out.png
2d.composite.uncovered.image.copy: 2d.composite.uncovered.image.copy.png
2d.composite.uncovered.image.destination-atop: 2d.composite.uncovered.image.destination-atop.png
2d.composite.uncovered.image.destination-in: 2d.composite.uncovered.image.destination-in.png
2d.composite.uncovered.image.source-in: 2d.composite.uncovered.image.source-in.png
2d.composite.uncovered.image.source-out: 2d.composite.uncovered.image.source-out.png
2d.composite.uncovered.nocontext.copy: 2d.composite.uncovered.nocontext.copy.png
2d.composite.uncovered.nocontext.destination-atop: 2d.composite.uncovered.nocontext.destination-atop.png
2d.composite.uncovered.nocontext.destination-in: 2d.composite.uncovered.nocontext.destination-in.png
2d.composite.uncovered.nocontext.source-in: 2d.composite.uncovered.nocontext.source-in.png
2d.composite.uncovered.nocontext.source-out: 2d.composite.uncovered.nocontext.source-out.png
2d.composite.uncovered.pattern.copy: 2d.composite.uncovered.pattern.copy.png
2d.composite.uncovered.pattern.destination-atop: 2d.composite.uncovered.pattern.destination-atop.png
2d.composite.uncovered.pattern.destination-in: 2d.composite.uncovered.pattern.destination-in.png
2d.composite.uncovered.pattern.source-in: 2d.composite.uncovered.pattern.source-in.png
2d.composite.uncovered.pattern.source-out: 2d.composite.uncovered.pattern.source-out.png
conformance-requirements/
2d.conformance.requirements.basics
2d.conformance.requirements.delete
2d.conformance.requirements.drawings
2d.conformance.requirements.missingargs
drawing-images-to-the-canvas/
2d.drawImage.3arg: images/green.png
2d.drawImage.5arg: images/green.png
2d.drawImage.9arg.basic: images/green-100x50.png | images/green.png
2d.drawImage.9arg.destpos: images/green.png
2d.drawImage.9arg.destsize: images/green.png
2d.drawImage.9arg.sourcepos: images/green-100x50.png | images/rgrg-256x256.png
2d.drawImage.9arg.sourcesize: images/green-100x50.png | images/rgrg-256x256.png
2d.drawImage.alpha: images/green-100x50.png
2d.drawImage.animated.gif: images/green-100x50.png | images/anim-gr.gif
2d.drawImage.broken: images/green-100x50.png | images/broken.png
2d.drawImage.canvas: images/green-100x50.png
2d.drawImage.clip: images/green-100x50.png
2d.drawImage.composite: images/green-100x50.png
2d.drawImage.detachedcanvas
2d.drawImage.floatsource: images/green.png
2d.drawImage.incomplete.emptysrc: images/green-100x50.png
2d.drawImage.incomplete.immediate: images/green-100x50.png
2d.drawImage.incomplete.nosrc: images/green-100x50.png
2d.drawImage.incomplete.reload: images/green-100x50.png
2d.drawImage.incomplete.removedsrc: images/green-100x50.png
2d.drawImage.multiple.decoded
2d.drawImage.negativedest: images/green-100x50.png | images/ggrr-256x256.png
2d.drawImage.negativedir: images/green-100x50.png | images/ggrr-256x256.png
2d.drawImage.negativesource: images/green-100x50.png | images/ggrr-256x256.png
2d.drawImage.nonexistent
2d.drawImage.nonfinite: images/green-100x50.png | images/redtransparent.png
2d.drawImage.nowrap: images/green-100x50.png | images/redtransparent.png
2d.drawImage.null
2d.drawImage.path: images/green-100x50.png
2d.drawImage.self.1: images/green-100x50.png
2d.drawImage.self.2: images/green-100x50.png
2d.drawImage.svg: images/green-100x50.png | images/green.svg
2d.drawImage.transform: images/green-100x50.png
2d.drawImage.wrongtype
2d.drawImage.wrongtype.paragraph
2d.drawImage.zerocanvas
2d.drawImage.zerosource: images/green-100x50.png
2d.drawImage.zerosource.image: images/green-100x50.png | images/red-zerowidth.svg | images/red-zeroheight.svg | images/red-zerosize.svg
drawing-rectangles-to-the-canvas/
2d.clearRect.basic: images/clear-100x50.png
2d.clearRect.clip: images/green-100x50.png
2d.clearRect.globalalpha: images/clear-100x50.png
2d.clearRect.globalcomposite: images/clear-100x50.png
2d.clearRect.negative: images/clear-100x50.png
2d.clearRect.nonfinite: images/green-100x50.png
2d.clearRect.path: images/green-100x50.png
2d.clearRect.shadow: images/green-100x50.png
2d.clearRect.transform: images/clear-100x50.png
2d.clearRect.transform.partial: images/clear-100x50.png
2d.clearRect.zero: images/green-100x50.png
2d.fillRect.basic: images/green-100x50.png
2d.fillRect.clip: images/green-100x50.png
2d.fillRect.negative: images/green-100x50.png
2d.fillRect.nonfinite: images/green-100x50.png
2d.fillRect.path: images/green-100x50.png
2d.fillRect.shadow: images/green-100x50.png
2d.fillRect.transform: images/green-100x50.png
2d.fillRect.zero: images/green-100x50.png
2d.strokeRect.basic: images/green-100x50.png
2d.strokeRect.clip: images/green-100x50.png
2d.strokeRect.globalalpha: images/clear-100x50.png
2d.strokeRect.globalcomposite: images/clear-100x50.png
2d.strokeRect.negative: images/green-100x50.png
2d.strokeRect.nonfinite: images/green-100x50.png
2d.strokeRect.path: images/green-100x50.png
2d.strokeRect.shadow: images/green-100x50.png
2d.strokeRect.transform: images/green-100x50.png
2d.strokeRect.zero.1: images/clear-100x50.png
2d.strokeRect.zero.2: images/clear-100x50.png
2d.strokeRect.zero.3: images/green-100x50.png
2d.strokeRect.zero.4: images/clear-100x50.png
2d.strokeRect.zero.5: images/green-100x50.png
fill-and-stroke-styles/
2d.fillStyle.CSSHSL: images/green-100x50.png
2d.fillStyle.CSSRGB: images/green-100x50.png
2d.fillStyle.colorObject: images/green-100x50.png
2d.fillStyle.colorObject.transparency: images/green-100x50.png
2d.fillStyle.colormix.currentcolor
2d.fillStyle.colormix
2d.fillStyle.default
2d.fillStyle.get.halftransparent
2d.fillStyle.get.semitransparent
2d.fillStyle.get.solid
2d.fillStyle.get.transparent
2d.fillStyle.invalidstring: images/green-100x50.png
2d.fillStyle.invalidtype: images/green-100x50.png
2d.fillStyle.lightdark.colorscheme
2d.fillStyle.lightdark
2d.fillStyle.lightdark.invalid
2d.fillStyle.parse.css-color-4-hsl-1: 2d.fillStyle.parse.css-color-4-hsl-1.png
2d.fillStyle.parse.css-color-4-hsl-2: 2d.fillStyle.parse.css-color-4-hsl-2.png
2d.fillStyle.parse.css-color-4-hsl-3: 2d.fillStyle.parse.css-color-4-hsl-3.png
2d.fillStyle.parse.css-color-4-hsl-4: 2d.fillStyle.parse.css-color-4-hsl-4.png
2d.fillStyle.parse.css-color-4-hsl-5: 2d.fillStyle.parse.css-color-4-hsl-5.png
2d.fillStyle.parse.css-color-4-hsl-6: 2d.fillStyle.parse.css-color-4-hsl-6.png
2d.fillStyle.parse.css-color-4-hsl-7: 2d.fillStyle.parse.css-color-4-hsl-7.png
2d.fillStyle.parse.css-color-4-hsl-8: 2d.fillStyle.parse.css-color-4-hsl-8.png
2d.fillStyle.parse.css-color-4-hsl-9: 2d.fillStyle.parse.css-color-4-hsl-9.png
2d.fillStyle.parse.css-color-4-hsla-1: 2d.fillStyle.parse.css-color-4-hsla-1.png
2d.fillStyle.parse.css-color-4-hsla-2: 2d.fillStyle.parse.css-color-4-hsla-2.png
2d.fillStyle.parse.css-color-4-hsla-3: 2d.fillStyle.parse.css-color-4-hsla-3.png
2d.fillStyle.parse.css-color-4-hsla-4: 2d.fillStyle.parse.css-color-4-hsla-4.png
2d.fillStyle.parse.css-color-4-hsla-5: 2d.fillStyle.parse.css-color-4-hsla-5.png
2d.fillStyle.parse.css-color-4-hsla-6: 2d.fillStyle.parse.css-color-4-hsla-6.png
2d.fillStyle.parse.css-color-4-hsla-7: 2d.fillStyle.parse.css-color-4-hsla-7.png
2d.fillStyle.parse.css-color-4-hsla-8: 2d.fillStyle.parse.css-color-4-hsla-8.png
2d.fillStyle.parse.css-color-4-hsla-9: 2d.fillStyle.parse.css-color-4-hsla-9.png
2d.fillStyle.parse.css-color-4-rgb-1: 2d.fillStyle.parse.css-color-4-rgb-1.png
2d.fillStyle.parse.css-color-4-rgb-2: 2d.fillStyle.parse.css-color-4-rgb-2.png
2d.fillStyle.parse.css-color-4-rgb-3: 2d.fillStyle.parse.css-color-4-rgb-3.png
2d.fillStyle.parse.css-color-4-rgb-4: 2d.fillStyle.parse.css-color-4-rgb-4.png
2d.fillStyle.parse.css-color-4-rgb-5: 2d.fillStyle.parse.css-color-4-rgb-5.png
2d.fillStyle.parse.css-color-4-rgb-6: 2d.fillStyle.parse.css-color-4-rgb-6.png
2d.fillStyle.parse.css-color-4-rgba-1: 2d.fillStyle.parse.css-color-4-rgba-1.png
2d.fillStyle.parse.css-color-4-rgba-2: 2d.fillStyle.parse.css-color-4-rgba-2.png
2d.fillStyle.parse.css-color-4-rgba-3: 2d.fillStyle.parse.css-color-4-rgba-3.png
2d.fillStyle.parse.css-color-4-rgba-4: 2d.fillStyle.parse.css-color-4-rgba-4.png
2d.fillStyle.parse.css-color-4-rgba-5: 2d.fillStyle.parse.css-color-4-rgba-5.png
2d.fillStyle.parse.css-color-4-rgba-6: 2d.fillStyle.parse.css-color-4-rgba-6.png
2d.fillStyle.parse.current.basic: images/green-100x50.png
2d.fillStyle.parse.current.changed: images/green-100x50.png
2d.fillStyle.parse.current.inherited: images/green-100x50.png
2d.fillStyle.parse.current.notcached: images/green-100x50.png
2d.fillStyle.parse.current.removed: 2d.fillStyle.parse.current.removed.png
2d.fillStyle.parse.current.stylesheet: images/green-100x50.png
2d.fillStyle.parse.current.systemcolor
2d.fillStyle.parse.hex3: 2d.fillStyle.parse.hex3.png
2d.fillStyle.parse.hex4: 2d.fillStyle.parse.hex4.png
2d.fillStyle.parse.hex6: 2d.fillStyle.parse.hex6.png
2d.fillStyle.parse.hex8: 2d.fillStyle.parse.hex8.png
2d.fillStyle.parse.hsl-1: 2d.fillStyle.parse.hsl-1.png
2d.fillStyle.parse.hsl-2: 2d.fillStyle.parse.hsl-2.png
2d.fillStyle.parse.hsl-3: 2d.fillStyle.parse.hsl-3.png
2d.fillStyle.parse.hsl-4: 2d.fillStyle.parse.hsl-4.png
2d.fillStyle.parse.hsl-5: 2d.fillStyle.parse.hsl-5.png
2d.fillStyle.parse.hsl-6: 2d.fillStyle.parse.hsl-6.png
2d.fillStyle.parse.hsl-clamp-negative-saturation: 2d.fillStyle.parse.hsl-clamp-negative-saturation.png
2d.fillStyle.parse.hsla-1: 2d.fillStyle.parse.hsla-1.png
2d.fillStyle.parse.hsla-2: 2d.fillStyle.parse.hsla-2.png
2d.fillStyle.parse.hsla-clamp-alpha-1: 2d.fillStyle.parse.hsla-clamp-alpha-1.png
2d.fillStyle.parse.hsla-clamp-alpha-2: 2d.fillStyle.parse.hsla-clamp-alpha-2.png
2d.fillStyle.parse.hsla-clamp-negative-saturation: 2d.fillStyle.parse.hsla-clamp-negative-saturation.png
2d.fillStyle.parse.html4: 2d.fillStyle.parse.html4.png
2d.fillStyle.parse.invalid.css-color-4-hsl-1: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsl-2: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsl-3: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsl-4: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsl-5: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsl-6: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsl-7: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsla-1: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsla-2: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-hsla-3: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgb-1: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgb-2: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgb-3: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgb-4: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgb-5: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgb-6: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgb-7: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgba-1: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgba-2: images/green-100x50.png
2d.fillStyle.parse.invalid.css-color-4-rgba-3: images/green-100x50.png
2d.fillStyle.parse.invalid.hex1: images/green-100x50.png
2d.fillStyle.parse.invalid.hex2: images/green-100x50.png
2d.fillStyle.parse.invalid.hex3: images/green-100x50.png
2d.fillStyle.parse.invalid.hex4: images/green-100x50.png
2d.fillStyle.parse.invalid.hex5: images/green-100x50.png
2d.fillStyle.parse.invalid.hex6: images/green-100x50.png
2d.fillStyle.parse.invalid.hex7: images/green-100x50.png
2d.fillStyle.parse.invalid.hex8: images/green-100x50.png
2d.fillStyle.parse.invalid.hsl-1: images/green-100x50.png
2d.fillStyle.parse.invalid.hsl-2: images/green-100x50.png
2d.fillStyle.parse.invalid.hsl-3: images/green-100x50.png
2d.fillStyle.parse.invalid.hsl-4: images/green-100x50.png
2d.fillStyle.parse.invalid.hsl-5: images/green-100x50.png
2d.fillStyle.parse.invalid.hsl-6: images/green-100x50.png
2d.fillStyle.parse.invalid.hsla-1: images/green-100x50.png
2d.fillStyle.parse.invalid.hsla-2: images/green-100x50.png
2d.fillStyle.parse.invalid.hsla-3: images/green-100x50.png
2d.fillStyle.parse.invalid.name-1: images/green-100x50.png
2d.fillStyle.parse.invalid.name-2: images/green-100x50.png
2d.fillStyle.parse.invalid.name-3: images/green-100x50.png
2d.fillStyle.parse.invalid.name-4: images/green-100x50.png
2d.fillStyle.parse.invalid.name-5: images/green-100x50.png
2d.fillStyle.parse.invalid.rgb-1: images/green-100x50.png
2d.fillStyle.parse.invalid.rgb-2: images/green-100x50.png
2d.fillStyle.parse.invalid.rgb-3: images/green-100x50.png
2d.fillStyle.parse.invalid.rgba-1: images/green-100x50.png
2d.fillStyle.parse.invalid.rgba-2: images/green-100x50.png
2d.fillStyle.parse.invalid.rgba-3: images/green-100x50.png
2d.fillStyle.parse.invalid.rgba-4: images/green-100x50.png
2d.fillStyle.parse.invalid.rgba-5: images/green-100x50.png
2d.fillStyle.parse.rgb-clamp-1: 2d.fillStyle.parse.rgb-clamp-1.png
2d.fillStyle.parse.rgb-clamp-2: 2d.fillStyle.parse.rgb-clamp-2.png
2d.fillStyle.parse.rgb-clamp-3: 2d.fillStyle.parse.rgb-clamp-3.png
2d.fillStyle.parse.rgb-clamp-4: 2d.fillStyle.parse.rgb-clamp-4.png
2d.fillStyle.parse.rgb-clamp-5: 2d.fillStyle.parse.rgb-clamp-5.png
2d.fillStyle.parse.rgb-eof: 2d.fillStyle.parse.rgb-eof.png
2d.fillStyle.parse.rgb-num: 2d.fillStyle.parse.rgb-num.png
2d.fillStyle.parse.rgb-percent: 2d.fillStyle.parse.rgb-percent.png
2d.fillStyle.parse.rgba-clamp-1: 2d.fillStyle.parse.rgba-clamp-1.png
2d.fillStyle.parse.rgba-clamp-2: 2d.fillStyle.parse.rgba-clamp-2.png
2d.fillStyle.parse.rgba-eof: 2d.fillStyle.parse.rgba-eof.png
2d.fillStyle.parse.rgba-num-1: 2d.fillStyle.parse.rgba-num-1.png
2d.fillStyle.parse.rgba-num-2: 2d.fillStyle.parse.rgba-num-2.png
2d.fillStyle.parse.rgba-percent: 2d.fillStyle.parse.rgba-percent.png
2d.fillStyle.parse.rgba-solid-1: 2d.fillStyle.parse.rgba-solid-1.png
2d.fillStyle.parse.rgba-solid-2: 2d.fillStyle.parse.rgba-solid-2.png
2d.fillStyle.parse.rgba-solid-3: 2d.fillStyle.parse.rgba-solid-3.png
2d.fillStyle.parse.rgba-solid-4: 2d.fillStyle.parse.rgba-solid-4.png
2d.fillStyle.parse.svg-1: 2d.fillStyle.parse.svg-1.png
2d.fillStyle.parse.svg-2: 2d.fillStyle.parse.svg-2.png
2d.fillStyle.parse.system
2d.fillStyle.parse.transparent-1: 2d.fillStyle.parse.transparent-1.png
2d.fillStyle.parse.transparent-2: 2d.fillStyle.parse.transparent-2.png
2d.fillStyle.relativecolor.currentcolor
2d.fillStyle.relativecolor
2d.fillStyle.toStringFunctionCallback
2d.gradient.colormix
2d.gradient.conic.invalid.inputs
2d.gradient.conic.negative.rotation: images/green-100x50.png
2d.gradient.conic.positive.rotation: images/green-100x50.png
2d.gradient.empty: images/green-100x50.png
2d.gradient.interpolate.alpha: 2d.gradient.interpolate.alpha.png
2d.gradient.interpolate.color: 2d.gradient.interpolate.color.png
2d.gradient.interpolate.coloralpha: 2d.gradient.interpolate.coloralpha.png
2d.gradient.interpolate.multiple: 2d.gradient.interpolate.multiple.png
2d.gradient.interpolate.outside: images/green-100x50.png
2d.gradient.interpolate.overlap: 2d.gradient.interpolate.overlap.png
2d.gradient.interpolate.overlap2: images/green-100x50.png
2d.gradient.interpolate.solid: images/green-100x50.png
2d.gradient.interpolate.vertical: 2d.gradient.interpolate.vertical.png
2d.gradient.interpolate.zerosize.fill: images/green-100x50.png
2d.gradient.interpolate.zerosize.fillRect: images/green-100x50.png
2d.gradient.interpolate.zerosize.fillText: images/green-100x50.png
2d.gradient.interpolate.zerosize.stroke: images/green-100x50.png
2d.gradient.interpolate.zerosize.strokeRect: images/green-100x50.png
2d.gradient.interpolate.zerosize.strokeText: images/green-100x50.png
2d.gradient.lightdark
2d.gradient.lightdark.invalid
2d.gradient.linear.nonfinite
2d.gradient.linear.transform.1: images/green-100x50.png
2d.gradient.linear.transform.2: images/green-100x50.png
2d.gradient.linear.transform.3: images/green-100x50.png
2d.gradient.object.compare
2d.gradient.object.crosscanvas: images/green-100x50.png
2d.gradient.object.current: 2d.gradient.object.current.png
2d.gradient.object.invalidcolor
2d.gradient.object.invalidoffset
2d.gradient.object.return
2d.gradient.object.type
2d.gradient.object.update: images/green-100x50.png
2d.gradient.radial.cone.behind: images/green-100x50.png
2d.gradient.radial.cone.beside: images/green-100x50.png
2d.gradient.radial.cone.bottom: images/green-100x50.png
2d.gradient.radial.cone.cylinder: images/green-100x50.png
2d.gradient.radial.cone.front: images/green-100x50.png
2d.gradient.radial.cone.shape1: images/green-100x50.png
2d.gradient.radial.cone.shape2: images/green-100x50.png
2d.gradient.radial.cone.top: images/green-100x50.png
2d.gradient.radial.equal: images/green-100x50.png
2d.gradient.radial.inside1: images/green-100x50.png
2d.gradient.radial.inside2: images/green-100x50.png
2d.gradient.radial.inside3: images/green-100x50.png
2d.gradient.radial.negative
2d.gradient.radial.nonfinite
2d.gradient.radial.outside1: images/green-100x50.png
2d.gradient.radial.outside2: images/green-100x50.png
2d.gradient.radial.outside3: images/green-100x50.png
2d.gradient.radial.touch1: images/green-100x50.png
2d.gradient.radial.touch2: images/green-100x50.png
2d.gradient.radial.touch3: images/green-100x50.png
2d.gradient.radial.transform.1: images/green-100x50.png
2d.gradient.radial.transform.2: images/green-100x50.png
2d.gradient.radial.transform.3: images/green-100x50.png
2d.gradient.relativecolor
2d.pattern.animated.gif: images/green-100x50.png | images/anim-gr.gif
2d.pattern.basic.canvas: images/green-100x50.png
2d.pattern.basic.image: images/green-100x50.png | images/green.png
2d.pattern.basic.nocontext: images/green-100x50.png
2d.pattern.basic.type: images/green.png
2d.pattern.basic.zerocanvas
2d.pattern.crosscanvas: images/green-100x50.png | images/green.png
2d.pattern.image.broken: images/broken.png
2d.pattern.image.incomplete.emptysrc
2d.pattern.image.incomplete.immediate
2d.pattern.image.incomplete.nosrc
2d.pattern.image.incomplete.reload
2d.pattern.image.incomplete.removedsrc
2d.pattern.image.nonexistent-but-loading
2d.pattern.image.nonexistent
2d.pattern.image.nosrc
2d.pattern.image.null
2d.pattern.image.string
2d.pattern.image.undefined
2d.pattern.image.zeroheight: images/red-zeroheight.svg
2d.pattern.image.zerowidth: images/red-zerowidth.svg
2d.pattern.modify.canvas1: images/green-100x50.png
2d.pattern.modify.canvas2: images/green-100x50.png
2d.pattern.modify.image1: images/green-100x50.png | images/green.png
2d.pattern.modify.image2: images/green-100x50.png | images/green.png
2d.pattern.paint.norepeat.basic: images/green-100x50.png | images/green.png
2d.pattern.paint.norepeat.coord1: images/green-100x50.png | images/green.png
2d.pattern.paint.norepeat.coord2: images/green-100x50.png | images/green.png
2d.pattern.paint.norepeat.coord3: images/green-100x50.png
2d.pattern.paint.norepeat.outside: images/green-100x50.png
2d.pattern.paint.norepeat.outside_arc: images/green-100x50.png | images/red-16x16.png
2d.pattern.paint.orientation.canvas: images/green-100x50.png
2d.pattern.paint.orientation.image: images/green-100x50.png | images/rrgg-256x256.png
2d.pattern.paint.repeat.basic: images/green-100x50.png | images/green-16x16.png
2d.pattern.paint.repeat.coord1: images/green-100x50.png | images/rgrg-256x256.png
2d.pattern.paint.repeat.coord2: images/green-100x50.png | images/ggrr-256x256.png
2d.pattern.paint.repeat.coord3: images/green-100x50.png | images/rgrg-256x256.png
2d.pattern.paint.repeat.outside: images/green-100x50.png | images/green-16x16.png
2d.pattern.paint.repeatx.basic: images/green-100x50.png | images/green-16x16.png
2d.pattern.paint.repeatx.coord1: images/green-100x50.png | images/red-16x16.png
2d.pattern.paint.repeatx.outside: images/green-100x50.png | images/red-16x16.png
2d.pattern.paint.repeaty.basic: images/green-100x50.png | images/green-16x16.png
2d.pattern.paint.repeaty.coord1: images/green-100x50.png | images/red-16x16.png
2d.pattern.paint.repeaty.outside: images/green-100x50.png | images/red-16x16.png
2d.pattern.repeat.case
2d.pattern.repeat.empty: images/green-100x50.png | images/green-1x1.png
2d.pattern.repeat.null
2d.pattern.repeat.nullsuffix
2d.pattern.repeat.undefined
2d.pattern.repeat.unrecognised
2d.pattern.repeat.unrecognisednull
2d.pattern.svgimage.nonexistent
2d.pattern.svgimage.zeroheight: images/red-zeroheight.svg
2d.pattern.svgimage.zerowidth: images/red-zerowidth.svg
2d.pattern.transform.identity: images/green-100x50.png
2d.pattern.transform.infinity: images/green-100x50.png
2d.pattern.transform.invalid
2d.strokeStyle.colorObject: images/green-100x50.png
2d.strokeStyle.colorObject.transparency: images/green-100x50.png
2d.strokeStyle.colormix
2d.strokeStyle.default
2d.strokeStyle.lightdark
2d.strokeStyle.parse.current.notcached: images/green-100x50.png
2d.strokeStyle.relativecolor
filters/
2d.filter.canvasFilterObject.blur.exceptions.tentative
2d.filter.canvasFilterObject.colorMatrix.tentative
2d.filter.canvasFilterObject.convolveMatrix.exceptions.tentative
2d.filter.canvasFilterObject.dropShadow.exceptions.tentative
2d.filter.canvasFilterObject.tentative
2d.filter.canvasFilterObject.turbulence.inputTypes.tentative
2d.filter.layers.blur.exceptions.tentative
2d.filter.layers.colorMatrix.tentative
2d.filter.layers.convolveMatrix.exceptions.tentative
2d.filter.layers.dropShadow.exceptions.tentative
2d.filter.layers.turbulence.inputTypes.tentative
2d.filter.value
global-linear-hdr-headroom/
attribute.tentative
clli-mdcv-png.tentative
drawing-state.tentative: html/canvas/element/global-linear-hdr-headroom/resources/iso21496-1-base_srgb-altr_none-use_base.jpg
iso21496-1-jpg.tentative
put-image-data.tentative
layers/
2d.layer.beginLayer-options.tentative
2d.layer.ctm.getTransform
2d.layer.exceptions-are-no-op.tentative
2d.layer.invalid-calls.beginLayer-reset-endLayer
2d.layer.invalid-calls.beginLayer-restore
2d.layer.invalid-calls.beginLayer-save-endLayer
2d.layer.invalid-calls.endLayer
2d.layer.invalid-calls.save-beginLayer-restore
2d.layer.invalid-calls.save-endLayer
2d.layer.layer-rendering-state-reset-in-layer
2d.layer.malformed-operations-with-promises
2d.layer.malformed-operations
2d.layer.valid-calls.beginLayer-endLayer
2d.layer.valid-calls.beginLayer-save
2d.layer.valid-calls.beginLayer
2d.layer.valid-calls.restore
2d.layer.valid-calls.save-beginLayer
2d.layer.valid-calls.save
2d.layer.valid-calls.save_reset_restore
2d.layer.valid-calls.save_restore
line-styles/
2d.line.cap.butt: images/green-100x50.png
2d.line.cap.closed: images/green-100x50.png
2d.line.cap.invalid
2d.line.cap.open: images/green-100x50.png
2d.line.cap.round: images/green-100x50.png
2d.line.cap.square: images/green-100x50.png
2d.line.cap.valid
2d.line.cross: images/green-100x50.png
2d.line.defaults
2d.line.fill.noop
2d.line.invalid.strokestyle
2d.line.join.bevel: images/green-100x50.png
2d.line.join.closed: images/green-100x50.png
2d.line.join.invalid
2d.line.join.miter: images/green-100x50.png
2d.line.join.open: images/green-100x50.png
2d.line.join.parallel: images/green-100x50.png
2d.line.join.round: images/green-100x50.png
2d.line.join.valid
2d.line.miter.acute: images/green-100x50.png
2d.line.miter.exceeded: images/green-100x50.png
2d.line.miter.invalid
2d.line.miter.lineedge: images/green-100x50.png
2d.line.miter.obtuse: images/green-100x50.png
2d.line.miter.rightangle: images/green-100x50.png
2d.line.miter.valid
2d.line.miter.within: images/green-100x50.png
2d.line.union: images/green-100x50.png
2d.line.width.basic: images/green-100x50.png
2d.line.width.invalid
2d.line.width.scaledefault: images/green-100x50.png
2d.line.width.transformed: images/green-100x50.png
2d.line.width.valid
path-objects/
2d.path.arc.angle.1: images/green-100x50.png
2d.path.arc.angle.2: images/green-100x50.png
2d.path.arc.angle.3: images/green-100x50.png
2d.path.arc.angle.4: images/green-100x50.png
2d.path.arc.angle.5: images/green-100x50.png
2d.path.arc.angle.6: images/green-100x50.png
2d.path.arc.angle.7: images/green-100x50.png
2d.path.arc.angle.8: images/green-100x50.png
2d.path.arc.default: images/green-100x50.png
2d.path.arc.empty: images/green-100x50.png
2d.path.arc.end: images/green-100x50.png
2d.path.arc.negative
2d.path.arc.nonempty: images/green-100x50.png
2d.path.arc.nonfinite: images/green-100x50.png
2d.path.arc.scale.1: images/green-100x50.png
2d.path.arc.scale.2: images/green-100x50.png
2d.path.arc.selfintersect.1: images/green-100x50.png
2d.path.arc.selfintersect.2: images/green-100x50.png
2d.path.arc.shape.1: images/green-100x50.png
2d.path.arc.shape.2: images/green-100x50.png
2d.path.arc.shape.3: images/green-100x50.png
2d.path.arc.shape.4: images/green-100x50.png
2d.path.arc.shape.5: images/green-100x50.png
2d.path.arc.twopie.1: images/green-100x50.png
2d.path.arc.twopie.2: images/green-100x50.png
2d.path.arc.twopie.3: images/green-100x50.png
2d.path.arc.twopie.4: images/green-100x50.png
2d.path.arc.twopie.5
2d.path.arc.twopie.6
2d.path.arc.zero.1: images/green-100x50.png
2d.path.arc.zero.2: images/green-100x50.png
2d.path.arc.zeroradius: images/green-100x50.png
2d.path.arcTo.coincide.1: images/green-100x50.png
2d.path.arcTo.coincide.2: images/green-100x50.png
2d.path.arcTo.collinear.1: images/green-100x50.png
2d.path.arcTo.collinear.2: images/green-100x50.png
2d.path.arcTo.collinear.3: images/green-100x50.png
2d.path.arcTo.ensuresubpath.1: images/green-100x50.png
2d.path.arcTo.ensuresubpath.2: images/green-100x50.png
2d.path.arcTo.ensuresubpath.3: images/green-100x50.png
2d.path.arcTo.negative
2d.path.arcTo.nonfinite: images/green-100x50.png
2d.path.arcTo.scale: images/green-100x50.png
2d.path.arcTo.shape.curve1: images/green-100x50.png
2d.path.arcTo.shape.curve2: images/green-100x50.png
2d.path.arcTo.shape.end: images/green-100x50.png
2d.path.arcTo.shape.start: images/green-100x50.png
2d.path.arcTo.transformation: images/green-100x50.png
2d.path.arcTo.zero.1: images/green-100x50.png
2d.path.arcTo.zero.2: images/green-100x50.png
2d.path.beginPath: images/green-100x50.png
2d.path.bezierCurveTo.basic: images/green-100x50.png
2d.path.bezierCurveTo.ensuresubpath.1: images/green-100x50.png
2d.path.bezierCurveTo.ensuresubpath.2: images/green-100x50.png
2d.path.bezierCurveTo.nonfinite: images/green-100x50.png
2d.path.bezierCurveTo.scaled: images/green-100x50.png
2d.path.bezierCurveTo.shape: images/green-100x50.png
2d.path.clip.basic.1: images/green-100x50.png
2d.path.clip.basic.2: images/green-100x50.png
2d.path.clip.empty: images/green-100x50.png
2d.path.clip.intersect: images/green-100x50.png
2d.path.clip.unaffected: images/green-100x50.png
2d.path.clip.winding.1: images/green-100x50.png
2d.path.clip.winding.2: images/green-100x50.png
2d.path.clip.winding.evenodd.1
2d.path.clip.winding.evenodd.2
2d.path.closePath.empty: images/green-100x50.png
2d.path.closePath.newline: images/green-100x50.png
2d.path.closePath.nextpoint: images/green-100x50.png
2d.path.closed.arc
2d.path.ellipse.basics
2d.path.fill.closed.basic: images/green-100x50.png
2d.path.fill.closed.unaffected: images/green-100x50.png
2d.path.fill.overlap: 2d.path.fill.overlap.png
2d.path.fill.repeated.after.many
2d.path.fill.winding.add: images/green-100x50.png
2d.path.fill.winding.evenodd.1
2d.path.fill.winding.evenodd.2
2d.path.fill.winding.subtract.1: images/green-100x50.png
2d.path.fill.winding.subtract.2: images/green-100x50.png
2d.path.fill.winding.subtract.3: images/green-100x50.png
2d.path.initial: images/green-100x50.png
2d.path.isPointInPath.arc
2d.path.isPointInPath.basic.1
2d.path.isPointInPath.basic.2
2d.path.isPointInPath.basic
2d.path.isPointInPath.bezier
2d.path.isPointInPath.bigarc
2d.path.isPointInPath.edge
2d.path.isPointInPath.empty
2d.path.isPointInPath.nobitmap
2d.path.isPointInPath.nobitmap.path2d
2d.path.isPointInPath.nobitmap.transform
2d.path.isPointInPath.nobitmap.winding
2d.path.isPointInPath.nonfinite
2d.path.isPointInPath.outside
2d.path.isPointInPath.subpath
2d.path.isPointInPath.transform.1
2d.path.isPointInPath.transform.2
2d.path.isPointInPath.transform.3
2d.path.isPointInPath.transform.4
2d.path.isPointInPath.unclosed
2d.path.isPointInPath.winding
2d.path.isPointInStroke.nobitmap
2d.path.isPointInStroke.nobitmap.path2d
2d.path.isPointInStroke.nobitmap.transform
2d.path.isPointInStroke.scaleddashes
2d.path.isPointInpath.invalid
2d.path.isPointInpath.multi.path
2d.path.lineTo.basic: images/green-100x50.png
2d.path.lineTo.ensuresubpath.1: images/green-100x50.png
2d.path.lineTo.ensuresubpath.2: images/green-100x50.png
2d.path.lineTo.nextpoint: images/green-100x50.png
2d.path.lineTo.nonfinite.details: images/clear-100x50.png
2d.path.lineTo.nonfinite: images/green-100x50.png
2d.path.moveTo.basic: images/green-100x50.png
2d.path.moveTo.multiple: images/green-100x50.png
2d.path.moveTo.newsubpath: images/green-100x50.png
2d.path.moveTo.nonfinite: images/green-100x50.png
2d.path.open.arc
2d.path.quadraticCurveTo.basic: images/green-100x50.png
2d.path.quadraticCurveTo.ensuresubpath.1: images/green-100x50.png
2d.path.quadraticCurveTo.ensuresubpath.2: images/green-100x50.png
2d.path.quadraticCurveTo.nonfinite: images/green-100x50.png
2d.path.quadraticCurveTo.scaled: images/green-100x50.png
2d.path.quadraticCurveTo.shape: images/green-100x50.png
2d.path.rect.basic: images/green-100x50.png
2d.path.rect.closed: images/green-100x50.png
2d.path.rect.end.1: images/green-100x50.png
2d.path.rect.end.2: images/green-100x50.png
2d.path.rect.negative
2d.path.rect.newsubpath: images/green-100x50.png
2d.path.rect.nonfinite: images/green-100x50.png
2d.path.rect.selfintersect: images/green-100x50.png
2d.path.rect.winding
2d.path.rect.zero.1: images/green-100x50.png
2d.path.rect.zero.2: images/green-100x50.png
2d.path.rect.zero.3: images/green-100x50.png
2d.path.rect.zero.4: images/green-100x50.png
2d.path.rect.zero.5: images/green-100x50.png
2d.path.rect.zero.6: images/green-100x50.png
2d.path.roundrect.1.radius.dompoint
2d.path.roundrect.1.radius.dompoint.single.argument
2d.path.roundrect.1.radius.dompointinit
2d.path.roundrect.1.radius.dompointinit.single.argument
2d.path.roundrect.1.radius.double
2d.path.roundrect.1.radius.double.single.argument
2d.path.roundrect.2.radii.1.dompoint
2d.path.roundrect.2.radii.1.dompointinit
2d.path.roundrect.2.radii.1.double
2d.path.roundrect.2.radii.2.dompoint
2d.path.roundrect.2.radii.2.dompointinit
2d.path.roundrect.2.radii.2.double
2d.path.roundrect.3.radii.1.dompoint
2d.path.roundrect.3.radii.1.dompointinit
2d.path.roundrect.3.radii.1.double
2d.path.roundrect.3.radii.2.dompoint
2d.path.roundrect.3.radii.2.dompointinit
2d.path.roundrect.3.radii.2.double
2d.path.roundrect.3.radii.3.dompoint
2d.path.roundrect.3.radii.3.dompointinit
2d.path.roundrect.3.radii.3.double
2d.path.roundrect.4.radii.1.dompoint
2d.path.roundrect.4.radii.1.dompointinit
2d.path.roundrect.4.radii.1.double
2d.path.roundrect.4.radii.2.dompoint
2d.path.roundrect.4.radii.2.dompointinit
2d.path.roundrect.4.radii.2.double
2d.path.roundrect.4.radii.3.dompoint
2d.path.roundrect.4.radii.3.dompointinit
2d.path.roundrect.4.radii.3.double
2d.path.roundrect.4.radii.4.dompoint
2d.path.roundrect.4.radii.4.dompointinit
2d.path.roundrect.4.radii.4.double
2d.path.roundrect.badinput
2d.path.roundrect.closed: images/green-100x50.png
2d.path.roundrect.end.1: images/green-100x50.png
2d.path.roundrect.end.2: images/green-100x50.png
2d.path.roundrect.end.3: images/green-100x50.png
2d.path.roundrect.end.4: images/green-100x50.png
2d.path.roundrect.negative
2d.path.roundrect.newsubpath: images/green-100x50.png
2d.path.roundrect.nonfinite: images/green-100x50.png
2d.path.roundrect.radius.intersecting.1
2d.path.roundrect.radius.intersecting.2
2d.path.roundrect.radius.negative
2d.path.roundrect.radius.noargument
2d.path.roundrect.radius.none
2d.path.roundrect.radius.toomany
2d.path.roundrect.selfintersect: images/green-100x50.png
2d.path.roundrect.winding
2d.path.roundrect.zero.1: images/green-100x50.png
2d.path.roundrect.zero.2: images/green-100x50.png
2d.path.roundrect.zero.3: images/green-100x50.png
2d.path.roundrect.zero.4: images/green-100x50.png
2d.path.roundrect.zero.5: images/green-100x50.png
2d.path.roundrect.zero.6: images/green-100x50.png
2d.path.stroke.empty: images/green-100x50.png
2d.path.stroke.overlap: 2d.path.stroke.overlap.png
2d.path.stroke.prune.arc: images/green-100x50.png
2d.path.stroke.prune.closed: images/green-100x50.png
2d.path.stroke.prune.corner: images/green-100x50.png
2d.path.stroke.prune.curve: images/green-100x50.png
2d.path.stroke.prune.line: images/green-100x50.png
2d.path.stroke.prune.rect: images/green-100x50.png
2d.path.stroke.scale1: images/green-100x50.png
2d.path.stroke.scale2: images/green-100x50.png
2d.path.stroke.skew: images/green-100x50.png
2d.path.stroke.unaffected: images/green-100x50.png
2d.path.stroke.union: images/green-100x50.png
2d.path.transformation.basic: images/green-100x50.png
2d.path.transformation.changing: images/green-100x50.png
2d.path.transformation.multiple: images/green-100x50.png
pixel-manipulation/
2d.imageData.create.and.resize
2d.imageData.create1.basic
2d.imageData.create1.initial
2d.imageData.create1.this
2d.imageData.create1.type
2d.imageData.create1.zero
2d.imageData.create2.basic
2d.imageData.create2.double
2d.imageData.create2.initial
2d.imageData.create2.large
2d.imageData.create2.negative
2d.imageData.create2.nonfinite
2d.imageData.create2.round
2d.imageData.create2.this
2d.imageData.create2.type
2d.imageData.create2.zero
2d.imageData.createImageBitmap.p3.rgba.unorm8
2d.imageData.createImageBitmap.srgb.rgba.float16
2d.imageData.createImageBitmap.srgb.rgba.unorm8
2d.imageData.createImageBitmap.svg.dataURI
2d.imageData.get.basic
2d.imageData.get.clamp
2d.imageData.get.double
2d.imageData.get.invalid
2d.imageData.get.large.crash
2d.imageData.get.length
2d.imageData.get.nonfinite
2d.imageData.get.nonpremul
2d.imageData.get.order.alpha
2d.imageData.get.order.cols
2d.imageData.get.order.rgb
2d.imageData.get.order.rows
2d.imageData.get.range
2d.imageData.get.rounding
2d.imageData.get.source.negative
2d.imageData.get.source.outside
2d.imageData.get.source.size
2d.imageData.get.type
2d.imageData.get.unaffected: images/green-100x50.png
2d.imageData.get.zero
2d.imageData.object.clamp
2d.imageData.object.ctor.array.bounds
2d.imageData.object.ctor.array
2d.imageData.object.ctor.basics
2d.imageData.object.ctor.pixelFormat
2d.imageData.object.ctor.size.bounds
2d.imageData.object.ctor.size
2d.imageData.object.nan
2d.imageData.object.properties
2d.imageData.object.readonly
2d.imageData.object.round
2d.imageData.object.set
2d.imageData.object.string
2d.imageData.object.undefined
2d.imageData.put.alpha: 2d.imageData.put.alpha.png
2d.imageData.put.basic: images/green-100x50.png
2d.imageData.put.basic.rgba.float16
2d.imageData.put.clip: images/green-100x50.png
2d.imageData.put.created: images/green-100x50.png
2d.imageData.put.cross: images/green-100x50.png
2d.imageData.put.dirty.negative: images/green-100x50.png
2d.imageData.put.dirty.outside: images/green-100x50.png
2d.imageData.put.dirty.rect1: images/green-100x50.png
2d.imageData.put.dirty.rect2: images/green-100x50.png
2d.imageData.put.dirty.zero: images/green-100x50.png
2d.imageData.put.modified: images/green-100x50.png
2d.imageData.put.nonfinite
2d.imageData.put.null
2d.imageData.put.path: images/green-100x50.png
2d.imageData.put.unaffected: images/green-100x50.png
2d.imageData.put.unchanged
2d.imageData.put.wrongtype: images/green-100x50.png
reset/
2d.reset.basic
2d.reset.state.direction
2d.reset.state.fill_style
2d.reset.state.filter
2d.reset.state.font
2d.reset.state.font_kerning
2d.reset.state.font_stretch
2d.reset.state.font_variant_caps
2d.reset.state.global_alpha
2d.reset.state.global_composite_operation
2d.reset.state.image_smoothing_enabled
2d.reset.state.image_smoothing_quality
2d.reset.state.letter_spacing
2d.reset.state.line_cap
2d.reset.state.line_dash
2d.reset.state.line_dash_offset
2d.reset.state.line_join
2d.reset.state.line_width
2d.reset.state.miter_limit
2d.reset.state.shadow_blur
2d.reset.state.shadow_color
2d.reset.state.shadow_offset_x
2d.reset.state.shadow_offset_y
2d.reset.state.stroke_style
2d.reset.state.text_align
2d.reset.state.text_baseline
2d.reset.state.text_rendering
2d.reset.state.transformation_matrix
2d.reset.state.word_spacing
shadows/
2d.shadow.alpha.1: images/green-100x50.png
2d.shadow.alpha.2: 2d.shadow.alpha.2.png
2d.shadow.alpha.3: 2d.shadow.alpha.3.png
2d.shadow.alpha.4: 2d.shadow.alpha.4.png
2d.shadow.alpha.5: 2d.shadow.alpha.5.png
2d.shadow.attributes.shadowBlur.initial
2d.shadow.attributes.shadowBlur.invalid
2d.shadow.attributes.shadowBlur.valid
2d.shadow.attributes.shadowColor.current.basic
2d.shadow.attributes.shadowColor.current.changed
2d.shadow.attributes.shadowColor.current.removed
2d.shadow.attributes.shadowColor.initial
2d.shadow.attributes.shadowColor.invalid
2d.shadow.attributes.shadowColor.valid
2d.shadow.attributes.shadowOffset.initial
2d.shadow.attributes.shadowOffset.invalid
2d.shadow.attributes.shadowOffset.valid
2d.shadow.canvas.alpha: 2d.shadow.canvas.alpha.png
2d.shadow.canvas.basic: images/green-100x50.png
2d.shadow.canvas.transparent.1: images/green-100x50.png
2d.shadow.canvas.transparent.2: images/green-100x50.png
2d.shadow.clip.1: images/green-100x50.png
2d.shadow.clip.2: images/green-100x50.png
2d.shadow.clip.3: images/green-100x50.png
2d.shadow.composite.1: images/green-100x50.png
2d.shadow.composite.2: images/green-100x50.png
2d.shadow.composite.3: images/green-100x50.png
2d.shadow.enable.blur: images/green-100x50.png
2d.shadow.enable.off.1: images/green-100x50.png
2d.shadow.enable.off.2: images/green-100x50.png
2d.shadow.enable.x: images/green-100x50.png
2d.shadow.enable.y: images/green-100x50.png
2d.shadow.gradient.alpha: 2d.shadow.gradient.alpha.png
2d.shadow.gradient.basic: images/green-100x50.png
2d.shadow.gradient.transparent.1: images/green-100x50.png
2d.shadow.gradient.transparent.2: images/green-100x50.png
2d.shadow.image.alpha: 2d.shadow.image.alpha.png | images/transparent50.png
2d.shadow.image.basic: images/green-100x50.png
2d.shadow.image.scale: images/green-100x50.png | images/redtransparent.png
2d.shadow.image.section: images/green-100x50.png | images/redtransparent.png
2d.shadow.image.transparent.1: images/green-100x50.png | images/transparent.png
2d.shadow.image.transparent.2: images/green-100x50.png | images/redtransparent.png
2d.shadow.offset.negativeX: images/green-100x50.png
2d.shadow.offset.negativeY: images/green-100x50.png
2d.shadow.offset.positiveX: images/green-100x50.png
2d.shadow.offset.positiveY: images/green-100x50.png
2d.shadow.outside: images/green-100x50.png
2d.shadow.pattern.alpha: 2d.shadow.pattern.alpha.png | images/transparent50.png
2d.shadow.pattern.basic: images/green-100x50.png
2d.shadow.pattern.transparent.1: images/green-100x50.png | images/transparent.png
2d.shadow.pattern.transparent.2: images/green-100x50.png | images/redtransparent.png
2d.shadow.stroke.basic: images/green-100x50.png
2d.shadow.stroke.cap.1: images/green-100x50.png
2d.shadow.stroke.cap.2: images/green-100x50.png
2d.shadow.stroke.join.1: images/green-100x50.png
2d.shadow.stroke.join.2: images/green-100x50.png
2d.shadow.stroke.join.3: images/green-100x50.png
2d.shadow.transform.1: images/green-100x50.png
2d.shadow.transform.2: images/green-100x50.png
text/
2d.text.align.default
2d.text.align.invalid
2d.text.align.valid
2d.text.baseline.default
2d.text.baseline.invalid
2d.text.baseline.valid
2d.text.direction.default
2d.text.direction.invalid
2d.text.direction.valid
2d.text.draw.align.center.complex-shaping
2d.text.draw.align.center: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.align.end.ltr: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.align.end.rtl: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.align.left: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.align.right: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.align.start.ltr: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.align.start.rtl: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.baseline.alphabetic: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.baseline.bottom: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.baseline.hanging: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.baseline.ideographic: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.baseline.middle: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.baseline.top: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.fill.maxWidth.NaN: images/green-100x50.png
2d.text.draw.fill.maxWidth.bound: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.fill.maxWidth.fontface: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.fill.maxWidth.negative: images/green-100x50.png
2d.text.draw.fill.maxWidth.small: images/green-100x50.png
2d.text.draw.fill.maxWidth.zero: images/green-100x50.png
2d.text.draw.fill.unaffected: images/green-100x50.png
2d.text.draw.fontface: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.fontface.notinpage: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.fontface.repeat: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.space.basic: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.space.collapse.end: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.space.collapse.nonspace: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.space.collapse.other: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.space.collapse.space: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.space.collapse.start: fonts/CanvasTest.ttf | images/green-100x50.png
2d.text.draw.stroke.unaffected: images/green-100x50.png
2d.text.drawing.style.absolute.spacing
2d.text.drawing.style.font-relative.spacing
2d.text.drawing.style.fontKerning
2d.text.drawing.style.fontKerning.with.uppercase
2d.text.drawing.style.fontStretch.change.font.tentative
2d.text.drawing.style.fontStretch.settings
2d.text.drawing.style.fontVariant.settings
2d.text.drawing.style.invalid.spacing
2d.text.drawing.style.letterSpacing.change.font
2d.text.drawing.style.letterSpacing.measure
2d.text.drawing.style.measure.direction
2d.text.drawing.style.measure.rtl.text
2d.text.drawing.style.measure.textAlign
2d.text.drawing.style.nonfinite.spacing
2d.text.drawing.style.reset.TextRendering
2d.text.drawing.style.reset.fontKerning.none
2d.text.drawing.style.textRendering.settings
2d.text.drawing.style.wordSpacing.change.font
2d.text.drawing.style.wordSpacing.measure
2d.text.font.default
2d.text.font.parse.basic
2d.text.font.parse.complex
2d.text.font.parse.complex2
2d.text.font.parse.family
2d.text.font.parse.invalid
2d.text.font.parse.size.percentage.default
2d.text.font.parse.size.percentage
2d.text.font.parse.system
2d.text.font.parse.tiny
2d.text.font.relative_size
2d.text.font.weight
2d.text.fontVariantCaps2
2d.text.lang.default
2d.text.lang.valid
2d.text.measure.actualBoundingBox.combining-mark-offset: fonts/mark-origin-y-test.ttf
2d.text.measure.actualBoundingBox: fonts/CanvasTest.ttf
2d.text.measure.actualBoundingBox.small-font: fonts/CanvasTest.ttf
2d.text.measure.actualBoundingBox.whitespace: fonts/CanvasTest.ttf
2d.text.measure.baselines: fonts/CanvasTest.ttf
2d.text.measure.emHeights-low-ascent: fonts/CanvasTest-ascent256.ttf
2d.text.measure.emHeights-zero-descent: fonts/CanvasTest-descent0.ttf
2d.text.measure.emHeights: fonts/CanvasTest.ttf
2d.text.measure.fontBoundingBox-reduced-ascent: fonts/CanvasTest-ascent256.ttf
2d.text.measure.fontBoundingBox-zero-descent: fonts/CanvasTest-descent0.ttf
2d.text.measure.fontBoundingBox.ahem: fonts/Ahem.ttf
2d.text.measure.fontBoundingBox: fonts/CanvasTest.ttf
2d.text.measure.lang: fonts/Lato-Medium.ttf
2d.text.measure.lang.inherit: fonts/Lato-Medium.ttf
2d.text.measure.width.basic: fonts/CanvasTest.ttf
2d.text.measure.width.empty: fonts/CanvasTest.ttf
2d.text.measure.width.nullCharacter: fonts/CanvasTest.ttf
2d.text.measure.width.space: fonts/CanvasTest.ttf
2d.text.setFont.mathFont
2d.text.shape.actualBoundingBox-exceptions.tentative
2d.text.shape.actualBoundingBox-full-text.tentative
2d.text.shape.actualBoundingBox.tentative: fonts/CanvasTest.ttf
2d.text.shape.advance-to-position-edge-cases.tentative: fonts/CanvasTest.ttf
2d.text.shape.advance-to-position-edges.tentative
2d.text.shape.advance-to-position.tentative
2d.text.shape.fillGlyphRun-range.tentative: fonts/CanvasTest.ttf
2d.text.shape.glyph-clusters-exceptions.tentative
2d.text.shape.glyph-clusters-position.tentative: fonts/CanvasTest.ttf
2d.text.shape.glyph-clusters-split.tentative
2d.text.shape.position-to-advance.tentative: fonts/CanvasTest.ttf
2d.text.shape.selection-rects-baselines.tentative
2d.text.shape.selection-rects-exceptions.tentative
2d.text.shape.selection-rects.tentative
2d.text.shape.strokeGlyphRun-range.tentative: fonts/CanvasTest.ttf
2d.text.variationSelectors
parent-style-relative-units
the-canvas-state/
2d.state.saverestore.bitmap: images/green-100x50.png
2d.state.saverestore.clip.2: images/green-100x50.png
2d.state.saverestore.clip: images/green-100x50.png
2d.state.saverestore.fillStyle
2d.state.saverestore.font
2d.state.saverestore.globalAlpha
2d.state.saverestore.globalCompositeOperation
2d.state.saverestore.lineCap
2d.state.saverestore.lineJoin
2d.state.saverestore.lineWidth
2d.state.saverestore.miterLimit
2d.state.saverestore.path: images/green-100x50.png
2d.state.saverestore.shadowBlur
2d.state.saverestore.shadowColor
2d.state.saverestore.shadowOffsetX
2d.state.saverestore.shadowOffsetY
2d.state.saverestore.stack
2d.state.saverestore.stackdepth
2d.state.saverestore.strokeStyle
2d.state.saverestore.textAlign
2d.state.saverestore.textBaseline
2d.state.saverestore.transformation: images/green-100x50.png
2d.state.saverestore.underflow
transformations/
2d.transformation.order: images/green-100x50.png
2d.transformation.rotate.direction: images/green-100x50.png
2d.transformation.rotate.nonfinite: images/green-100x50.png
2d.transformation.rotate.radians: images/green-100x50.png
2d.transformation.rotate.wrap: images/green-100x50.png
2d.transformation.rotate.wrapnegative: images/green-100x50.png
2d.transformation.rotate.zero: images/green-100x50.png
2d.transformation.scale.basic: images/green-100x50.png
2d.transformation.scale.large: images/green-100x50.png
2d.transformation.scale.multiple: images/green-100x50.png
2d.transformation.scale.negative: images/green-100x50.png
2d.transformation.scale.nonfinite: images/green-100x50.png
2d.transformation.scale.zero: images/green-100x50.png
2d.transformation.setTransform.multiple: images/green-100x50.png
2d.transformation.setTransform.nonfinite: images/green-100x50.png
2d.transformation.setTransform.skewed: images/green-100x50.png
2d.transformation.transform.identity: images/green-100x50.png
2d.transformation.transform.multiply: images/green-100x50.png
2d.transformation.transform.nonfinite: images/green-100x50.png
2d.transformation.transform.skewed: images/green-100x50.png
2d.transformation.translate.basic: images/green-100x50.png
2d.transformation.translate.nonfinite: images/green-100x50.png
video/
2d.video.invalid
wide-gamut-canvas/
2d.color.space.getImageData.convert
2d.color.space.p3.fillText: fonts/Ahem.ttf
2d.color.space.p3.fillText.shadow: fonts/Ahem.ttf
2d.color.space.p3.strokeText: fonts/Ahem.ttf
2d.color.space.toBlob.convert
2d.color.space.toBlob.toDataURL.jpeg.linear.float
2d.color.space.toBlob.toDataURL.png.linear.float
2d.color.space.toDataURL.convert
`.trim().split('\n')) {
    if (line.endsWith('/')) { directory = line === './' ? '' : line; continue; }
    const [name, files] = line.split(': ');
    out.push({ directory, name, files: files ? files.split(' | ') : [] });
  }
  return out;
})();
