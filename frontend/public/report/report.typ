// The PDF report of EDA Studio. All words and numbers come from story.json, which src/lib/report/story.ts makes.
#let s = json("story.json")

/* ================================================================== */
/* Colours and type: the site's own                                    */
/* ================================================================== */
#let ink = rgb("#18181b")
#let body-ink = rgb("#3f3f46")
#let soft = rgb("#63636b")
#let rule = rgb("#e4e7ee")
#let wash = rgb("#f4f7fc")
#let tones = (blue: rgb("#0071e3"), rose: rgb("#e11d48"), amber: rgb("#d97706"), green: rgb("#059669"), violet: rgb("#7c3aed"), teal: rgb("#0e8fa8"), ink: ink, quiet: rgb("#c9c9d0"))
#let blue = tones.blue
#let sans = ("Plus Jakarta Sans", "Noto Sans", "Noto Sans Devanagari")
#let serif(size, body, ..more) = text(font: ("Instrument Serif", ..sans), size: size, tracking: -0.012em, weight: 400, ..more, body)
/// See-through, and the solid colour that looks the same on white
#let clear(tone, a) = tone.transparentize((1 - a) * 100%)
#let pale(tone, a) = color.mix((tone, a * 100%), (white, (1 - a) * 100%), space: rgb)
#let deep(tone) = color.mix((tone, 72%), (black, 28%), space: rgb)

#set document(title: s.name + ": what the data says", author: "MathOML EDA Studio", description: s.lead, keywords: ("exploratory data analysis", "statistics", s.name))
#set text(font: sans, size: 9.4pt, fill: ink, lang: "en", hyphenate: false)
#set par(leading: 0.74em, spacing: 1.1em)
#set page(
  paper: "a4", margin: (x: 54pt, top: 66pt, bottom: 60pt), header-ascent: 26pt, footer-descent: 24pt,
  header: context if here().page() > 1 { set text(size: 7.6pt, fill: soft); grid(columns: (1fr, auto), s.name, [MathOML EDA Studio]) },
  background: context {
    let page = here().page()
    for m in query(<band>).filter(m => m.location().page() == page) { place(top, rect(width: 100%, height: 236pt, fill: gradient.linear(pale(tones.at(m.value), 0.2), pale(tones.at(m.value), 0.08), white, angle: 90deg))) }
  },
  footer: context if here().page() > 1 { set text(size: 7.6pt, fill: soft); grid(columns: (1fr, auto), s.date, [#counter(page).display() of #counter(page).final().first()]) },
)

/// The last two words stay together, so that no short one is left alone on a line
#let tied(t) = if type(t) == str and t.len() > 40 { t.replace(regex(" (\S{1,12})$"), m => "\u{a0}" + m.captures.first()) } else { t }
/// Text with the passages between two marks in bold
#let rich(t) = for (i, piece) in tied(t).split("\u{1}").enumerate() {
  if i == 0 { piece } else {
    let parts = piece.split("\u{2}")
    text(weight: 600, fill: ink, parts.first())
    parts.slice(1).join("")
  }
}

/* ================================================================== */
/* Pieces                                                              */
/* ================================================================== */
/// Lines of about the same length, so that no word is left alone on the last one
#let balanced(body) = layout(size => {
  let tall(w) = measure(block(width: w, body)).height
  let full = tall(size.width)
  let (lo, hi) = (size.width * 0.45, size.width)
  // Letters of another script make a line a little taller. Only a whole line more counts.
  for _ in range(7) { let mid = (lo + hi) / 2; if tall(mid) > full + 6pt { lo = mid } else { hi = mid } }
  block(width: hi, body)
})
// Names such as reading_01 stay whole. Only long ones may break, after an underscore.
#show "_": [\_#sym.zws]
#show regex("[\p{L}\p{N}]+(_[\p{L}\p{N}]+)+"): it => if it.text.len() <= 26 { box(it) } else { it }
// Kruskal–Wallis and 2–5 stay on one line
#show "–": [–#sym.wj]
// A name that was cut can end a sentence
#show "….": "…"
#show "far-off": box[far-off]
#show heading.where(level: 1): it => { set par(leading: 0.3em); balanced(serif(32pt, it.body)) }
#show heading.where(level: 2): it => block(above: 22pt, below: 12pt, sticky: true, text(size: 10.6pt, weight: 600, it.body))

/// The head of a chapter, with the one number to remember
#let masthead(id, tone, title, words, key) = block(above: 0pt, width: 100%, inset: (top: 8pt, bottom: 20pt), below: 20pt,
  grid(columns: if key == none { (1fr,) } else { (1fr, 128pt) }, column-gutter: 30pt, align: (start + top, end + top),
    { block(below: 15pt)[#heading(level: 1, title) #label(id)]; text(size: 10.4pt, fill: body-ink, rich(words)) },
    ..if key != none { ({
      let n = key.big.len()
      let size = if n <= 4 { 58pt } else if n <= 7 { 42pt } else { 30pt }
      // Letters such as y reach below the line
      block(above: 0pt, below: if key.big.contains(regex("[gjpqy]")) { size * 0.22 + 7pt } else { 9pt }, serif(size, fill: deep(tone), key.big))
      text(size: 8.2pt, fill: deep(tone), key.small)
    },) }))
/// A chapter that starts a page, on its own colour
#let opening(id, tone-name, title, words, key: none) = {
  pagebreak(weak: true)
  [#metadata(tone-name) <band>]
  masthead(id, tones.at(tone-name), title, words, key)
}
/// A chapter that follows on the same page
#let chapter(id, title, words) = {
  block(above: 38pt, below: 13pt, sticky: true)[#heading(level: 1, title) #label(id)]
  block(below: 18pt, width: 84%, sticky: true, text(size: 10.4pt, fill: body-ink, rich(words)))
}
/// A part with a heading of its own that stays together
#let section(body) = block(above: 28pt, below: 0pt, breakable: false, width: 100%, body)
#let card(body, fill: wash, inset: 15pt) = block(fill: fill, radius: 9pt, inset: inset, width: 100%, breakable: false, body)
#let note(body) = block(above: 11pt, below: 0pt, text(size: 7.9pt, fill: soft, { set par(leading: 0.65em); tied(body) }))
#let small-title(body) = block(below: 11pt, sticky: true, text(size: 9.4pt, weight: 600, body))
#let bar(share, tone: blue, height: 4pt, track: rule) = box(width: 100%, height: height, {
  place(rect(width: 100%, height: height, radius: height / 2, fill: track))
  if share > 0 { place(rect(width: calc.min(calc.max(share, 0.012), 1) * 100%, height: height, radius: height / 2, fill: tone)) }
})
#let fact(f, size: 32pt) = { block(above: 0pt, below: 8pt, serif(size, f.big)); text(size: 8.3pt, fill: soft, { set par(leading: 0.6em); f.small }) }
/// A name and a value over a bar
#let meter(name, value, share, tone: blue, height: 4pt, strong: false) = block(above: 0pt, below: 11pt, breakable: false, {
  let w = if strong { 600 } else { 400 }
  grid(columns: (1fr, auto), column-gutter: 8pt, text(weight: w, name), text(weight: w, fill: if strong { ink } else { soft }, value))
  block(above: 5pt, below: 0pt, bar(share, tone: tone, height: height))
})
/// Two columns of equal length
#let halves(items, gutter: 26pt) = { let n = calc.ceil(items.len() / 2); grid(columns: (1fr, 1fr), column-gutter: gutter, items.slice(0, n).join(), items.slice(n).join()) }
#let signed(v, digits: 2) = {
  let t = str(calc.round(calc.abs(v), digits: digits))
  if digits == 2 { let parts = t.split("."); t = parts.first() + "." + (parts.at(1, default: "") + "00").slice(0, 2) }
  if v < 0 and t.contains(regex("[1-9]")) { "−" + t } else { t }
}

/* ---- Drawing. Every place is a share of the picture, from the bottom left. ---- */
#let at-of(p, w, h) = (p.at(0) * w, (1 - p.at(1)) * h)
#let draw(l, w, h) = {
  let tone = tones.at(l.tone)
  if l.kind == "line" and l.at.len() > 1 {
    let (first, ..rest) = l.at
    place(curve(stroke: (paint: clear(tone, l.at("fade", default: 1)), thickness: l.width * 1pt, join: "round", cap: "round", dash: if l.at("dashed", default: false) { (3pt, 3pt) } else { none }),
      curve.move(at-of(first, w, h)), ..rest.map(p => curve.line(at-of(p, w, h)))))
  } else if l.kind == "area" and l.top.len() > 1 {
    let (first, ..rest) = l.top + l.low.rev()
    place(curve(fill: clear(tone, l.fade), curve.move(at-of(first, w, h)), ..rest.map(p => curve.line(at-of(p, w, h))), curve.close()))
  } else if l.kind == "dots" {
    for p in l.at { let (x, y) = at-of(p, w, h); place(dx: x - l.size * 1pt, dy: y - l.size * 1pt, circle(radius: l.size * 1pt, fill: clear(tone, l.fade))) }
  } else if l.kind == "note" {
    let (x, y) = at-of(l.at, w, h)
    place(dx: x - if l.side == "right" { 84pt } else { 0pt }, dy: y, box(width: 80pt, align(if l.side == "right" { end } else { start }, text(weight: 600, fill: tone, l.text))))
  }
}
#let plot(p, height: 190pt) = figure(alt: p.alt, layout(size => {
  let edge = if p.y.len() > 0 { 36pt } else { 0pt }
  let (w, h) = (size.width - edge - 2pt, height)
  set text(size: 7.5pt, fill: soft)
  set align(start + top)
  if p.yTitle != "" { block(below: 10pt, p.yTitle) }
  block(above: 0pt, below: 0pt, width: size.width, height: h + if p.x.len() > 0 { 17pt } else { 3pt }, {
    if p.y.len() == 0 { place(rect(width: size.width, height: h, radius: 8pt, fill: wash)) }
    for t in p.y {
      place(dx: edge, dy: (1 - t.at) * h, line(length: w, stroke: 0.5pt + rule))
      place(dy: (1 - t.at) * h - 4pt, box(width: edge - 8pt, align(end, t.label)))
    }
    place(dx: edge, block(width: w, height: h, for l in p.layers { draw(l, w, h) }))
    for t in p.x { place(dx: edge + t.at * w - 35pt, dy: h + 8pt, box(width: 70pt, align(center, t.label))) }
  })
  if p.xTitle != "" { block(above: 6pt, below: 0pt, width: 100%, align(end, p.xTitle)) }
}))
#let small-bars(v, h: 26pt, tone: blue) = layout(size => box(width: size.width, height: h, {
  let step = size.width / v.len()
  for (i, x) in v.enumerate() { if x > 0 { let tall = calc.max(x * h, 0.8pt); place(dx: i * step, dy: h - tall, rect(width: step - 0.9pt, height: tall, radius: (top: 0.9pt), fill: pale(tone, 0.72))) } }
}))
#let tidy(head, body, columns, text-columns: (0,)) = {
  set text(size: 8pt, number-width: "tabular")
  set par(leading: 0.5em)
  let made = table(columns: columns, align: (x, y) => if x in text-columns { start + bottom } else { end + bottom }, stroke: none, inset: (x: 3.5pt, y: 5.5pt),
    table.header(..head.map(h => table.cell(stroke: (bottom: 0.9pt + ink), text(size: 7.4pt, fill: soft, h)))),
    ..for r in body { r.enumerate().map(((j, c)) => table.cell(breakable: false, stroke: (bottom: 0.5pt + rule), if j == 0 { text(weight: 600, c) } else { c })) })
  // A table that fits on a page is not split, so that no single row is left behind
  context { let tall = measure(block(width: 487pt, made)).height; block(above: 0pt, below: 0pt, breakable: tall > 380pt, made) }
}

/* ================================================================== */
/* Cover                                                               */
/* ================================================================== */
#page(margin: 0pt, fill: gradient.linear(rgb("#cfe3fb"), rgb("#eaf3fe"), rgb("#ffffff"), angle: 90deg), {
  // The logo in the proportions of the site's header
  place(dx: 54pt, dy: 50pt, grid(columns: 2, column-gutter: 8.6pt, align: horizon, image("logo.svg", width: 27pt, alt: "MathOML logo"), {
    text(size: 15.5pt, weight: 700, tracking: -0.04em)[Math]; h(0.9pt)
    text(font: "Instrument Serif", size: 16.8pt, style: "italic", tracking: -0.02em, fill: blue)[OML]
  }))
  place(dx: 54pt, dy: 124pt, context {
    // The largest size at which no word is broken and the name takes three lines at most
    let fits(z) = s.name.split(" ").all(w => measure(serif(z, w)).width <= 487pt) and measure(block(width: 487pt, { set par(leading: 0.26em); serif(z, s.name) })).height <= z * 3.1
    let size = (76pt, 64pt, 54pt, 46pt, 38pt, 32pt).find(fits)
    let small = size == none
    if small { size = 32pt }
    block(width: 487pt, {
      set par(leading: 0.26em)
      block(below: size * 0.3, serif(size, hyphenate: small, s.name))
      block(above: 0pt, serif(calc.max(size, 46pt), style: "italic", fill: blue)[what the data says])
    })
  })
  // One ridge for each number column: the shape of the data itself
  let n = s.ridges.len()
  if n > 0 {
    let w = 487pt
    let step = calc.min(300pt / n, 46pt)
    let tall = calc.min(calc.max(step * 1.75, 46pt), 110pt)
    let top = 694pt - step * (n - 1)
    place(figure(alt: s.ridgeNote, block(width: 595pt, height: 700pt, {
      set align(start + std.top)
      for (i, r) in s.ridges.enumerate() {
        let base = top + i * step
        let t = if n > 1 { i / (n - 1) } else { 0 }
        let tone = color.mix((rgb("#0071e3"), (1 - t) * 100%), (rgb("#7c3aed"), t * 100%), space: rgb)
        let points = r.y.enumerate().map(((k, y)) => (k / (r.y.len() - 1) * w, base - y * tall))
        let (first, ..rest) = points
        place(dx: 54pt, curve(fill: gradient.linear(pale(tone, 0.62), pale(tone, 0.14), angle: 90deg), curve.move((0pt, base)), ..points.map(p => curve.line(p)), curve.line((w, base)), curve.close()))
        place(dx: 54pt, curve(stroke: (paint: tone, thickness: 1.2pt, join: "round"), curve.move(first), ..rest.map(p => curve.line(p))))
      }
    })))
    place(dx: 54pt, dy: 708pt, block(width: 487pt, text(size: 8pt, fill: soft, s.ridgeNote)))
  }
  place(dx: 54pt, dy: 772pt, block(width: 487pt, { set text(size: 9pt); grid(columns: (1fr, auto), { text(weight: 600, s.size); if s.source != "" { linebreak(); text(size: 8pt, fill: soft, s.source) } }, text(fill: soft, s.date)) }))
})

/* ================================================================== */
/* The short version                                                   */
/* ================================================================== */
#let chapters = (
  ("health", "How sound the data is", true), ("columns", "Every column at a glance", true), ("links", "What moves together", s.links != none), ("groups", "Where groups differ", s.groups != none), ("space", "Three numbers at once", s.space != none),
  ("time", "How it changes over time", s.time != none), ("model", "What can be predicted", s.model != none), ("families", "Which rows are alike", s.families != none or s.odd.len() > 0),
  ..if s.gallery != none { (("charts", s.gallery.name, true),) }, ("recipe", "How the table was prepared", true), ("next", "What to do next", s.next.len() + s.questions.len() > 0), ("reference", "All the numbers", true), ("methods", "How it was worked out", s.methods.len() > 0),
).filter(c => c.at(2))
#let page-of(id) = context link(label(id), str(counter(page).at(label(id)).first()))

#block(below: 20pt)[#heading(level: 1)[The short version] <short>]
#block(below: 30pt, width: 92%, { set par(leading: 0.34em); balanced(serif(25pt, fill: blue, style: "italic", s.lead)); if s.caveat != "" { block(above: 14pt, text(size: 9.4pt, fill: soft, s.caveat)) } })
#grid(columns: s.facts.map(_ => 1fr), column-gutter: 18pt, ..s.facts.map(f => block(stroke: (top: 1.2pt + ink), inset: (top: 13pt), width: 100%, fact(f))))
#if s.findings.len() > 0 {
  v(14pt)
  [== Worth knowing]
  for (i, f) in s.findings.enumerate() {
    block(above: 0pt, below: 0pt, breakable: false, width: 100%, inset: (y: 11pt), stroke: (top: 0.5pt + rule), grid(columns: (26pt, 1fr, auto), column-gutter: 8pt,
      serif(25pt, fill: blue, str(i + 1)),
      { block(below: 6pt, text(size: 11pt, weight: 600, tied(f.title))); text(fill: soft, tied(f.text)) },
      align(horizon, text(size: 8pt, fill: soft)[page #page-of(f.chapter)])))
  }
}
#if s.start != none {
  block(above: 20pt, below: 0pt, breakable: false, width: 100%, fill: gradient.linear(rgb("#0071e3"), rgb("#004a99"), angle: 20deg), radius: 11pt, inset: 18pt, { set text(fill: white); text(size: 8.6pt)[A good first step]; block(above: 9pt, below: 8pt, serif(21pt, s.start.title)); s.start.text })
}
#section[
  == In this report
  #halves(chapters.map(c => block(above: 0pt, below: 8pt, link(label(c.at(0)), { set text(size: 8.8pt); grid(columns: (1fr, auto), column-gutter: 6pt, c.at(1), text(fill: soft, page-of(c.at(0)))) }))))
]

/* ================================================================== */
/* Health and columns                                                  */
/* ================================================================== */
#let health-tone(v) = if v >= 85 { tones.green } else if v >= 70 { tones.amber } else { tones.rose }
#opening("health", if s.health.score >= 85 { "green" } else if s.health.score >= 70 { "amber" } else { "rose" }, s.health.verdict, s.health.text)
#grid(columns: (128pt, 1fr), column-gutter: 32pt, align: horizon,
  figure(alt: "Data quality " + str(s.health.score) + " out of 100", box(width: 128pt, height: 128pt, {
    let arc(share) = range(0, calc.max(int(calc.round(share * 120)), 1) + 1).map(k => { let a = k / 120 * 360deg - 90deg; (64pt + 58pt * calc.cos(a), 64pt + 58pt * calc.sin(a)) })
    let ring(points, paint) = { let (first, ..rest) = points; place(top + left, curve(stroke: (paint: paint, thickness: 9pt, cap: "round"), curve.move(first), ..rest.map(p => curve.line(p)))) }
    ring(arc(1), rule)
    ring(arc(s.health.score / 100), health-tone(s.health.score))
    place(center + horizon, stack(spacing: 6pt, serif(46pt, str(s.health.score)), text(size: 8pt, fill: soft)[out of 100]))
  })),
  for p in s.health.parts { meter(p.name, p.note, p.score / 100, tone: if p.score >= 85 { tones.green } else if p.score >= 60 { tones.amber } else { tones.rose }) })
#if s.health.gaps.len() > 0 [
  == What the gaps depend on
  #for g in s.health.gaps { block(breakable: false, above: 13pt, below: 0pt, grid(columns: (112pt, 1fr), column-gutter: 18pt, { text(weight: 600, g.column); block(above: 7pt, below: 6pt, bar(g.share, tone: tones.rose)); text(size: 8pt, fill: soft)[#calc.round(g.share * 100, digits: 1)% empty] }, text(size: 9pt, fill: body-ink, tied(g.text)))) }
]
#if s.health.notes.len() > 0 [
  == Worth keeping in mind
  #for n in s.health.notes { block(breakable: false, above: 11pt, below: 0pt, grid(columns: (150pt, 1fr), column-gutter: 18pt, text(weight: 600, n.title), text(size: 9pt, fill: body-ink, tied(n.text)))) }
]

// The list of columns stays in one piece where it can
#if 300 + s.health.gaps.len() * 46 + s.health.notes.len() * 44 + 100 + s.columns.map(c => calc.max(42, 24 + 13 * calc.ceil(c.name.len() / 19))).sum(default: 0) > 716 { pagebreak(weak: true) }
#chapter("columns", "Every column at a glance", "What each column holds, and what a usual value looks like.")
#let many = s.columns.len() > 14
#table(columns: (112pt, 1fr, 132pt), column-gutter: 16pt, stroke: none, inset: (x: 0pt, y: if many { 4.6pt } else { 8.5pt }), align: horizon,
  table.header(..("Column", "In words", "Its values").map(h => table.cell(inset: (x: 0pt, y: 5pt), stroke: (bottom: 0.9pt + ink), text(size: 7.4pt, fill: soft, h)))),
  ..for c in s.columns { (
    table.cell(breakable: false, stroke: (bottom: 0.5pt + rule), { block(below: 5pt, text(weight: 600, c.name)); text(size: 7.9pt, fill: soft)[#c.kind#if c.empty != "" { text(fill: tones.rose)[, #c.empty] }] }),
    table.cell(breakable: false, stroke: (bottom: 0.5pt + rule), text(size: 8.8pt, fill: body-ink, { set par(leading: 0.62em); rich(c.line) })),
    table.cell(breakable: false, stroke: (bottom: 0.5pt + rule), if c.bars.len() > 0 { small-bars(c.bars, h: if many { 20pt } else { 26pt }) } else if c.labels.len() > 0 {
      stack(spacing: 4pt, ..c.labels.slice(0, calc.min(c.labels.len(), 3)).map(l => grid(columns: (52pt, 1fr, 22pt), column-gutter: 5pt, align: horizon, box(height: 7.4pt, clip: true, text(size: 7.3pt, l.name)), bar(l.share, tone: pale(blue, 0.72)), align(end, text(size: 7.3pt, fill: soft)[#calc.round(l.share * 100)%]))))
    }),
  ) })
#if s.moreColumns > 0 { note[#s.moreColumns more #if s.moreColumns == 1 [column is] else [columns are] listed under #link(<reference>)[All the numbers].] }

/* ================================================================== */
/* What the data shows                                                 */
/* ================================================================== */
#if s.links != none {
  let k = s.links
  opening("links", "blue", k.title, k.text, key: k.key)
  let n = k.names.len()
  let matrix = section[
    == Every column against every other
    #grid(columns: (1fr, 176pt), column-gutter: 28pt,
      figure(alt: "Strength of the link between every pair of columns. The strongest are listed beside it.", layout(size => {
        set text(size: if n > 11 { 6.5pt } else { 7.4pt }, fill: soft)
        set align(start + top)
        // The names take the room of the longest
        let long = calc.min(calc.max(..k.names.map(a => measure(a).width)) + 2pt, 84pt)
        let edge = long + 9pt
        let cell = calc.min((size.width - edge) / n, 22pt)
        grid(columns: (edge, ..k.names.map(_ => cell)),
          ..for (i, a) in k.names.enumerate() {
            (box(height: cell, width: edge - 7pt, clip: true, align(end + horizon, a)),) + range(n).map(j => {
              let v = k.cells.at(i).at(j)
              box(width: cell, height: cell, inset: 0.8pt, rect(width: 100%, height: 100%, radius: 2.4pt, fill: if i == j { rgb("#f0f0f3") } else { color.mix((if v < 0 { tones.rose } else { blue }, calc.abs(v) * 100%), (rgb("#f1f4f9"), (1 - calc.abs(v)) * 100%), space: rgb) },
                if i != j and cell > 17pt { set align(center + horizon); text(size: 6.6pt, fill: if calc.abs(v) > 0.55 { white } else { soft }, signed(v, digits: 1)) }))
            })
          },
          [], ..k.names.map(a => box(width: cell, inset: (top: 5pt), align(center, rotate(90deg, reflow: true, box(width: long, height: 9pt, clip: true, align(start + horizon, a)))))))
      })),
      {
        block(below: 12pt, text(size: 8.2pt, fill: soft)[The strongest of #k.tested pairs])
        set text(size: 8.6pt)
        for t in k.top { block(above: 0pt, below: 9.5pt, { grid(columns: (1fr, auto), column-gutter: 6pt, [#t.a and #t.b], text(weight: 600, signed(t.value))); block(above: 4.5pt, below: 0pt, bar(calc.abs(t.value), height: 2.8pt, tone: if t.value < 0 { tones.rose } else { blue })) }) }
      })
    #note[Blue pairs rise together, red pairs move in opposite directions, and a stronger colour means a closer link. Links with a category have no direction.]
  ]
  // The picture takes what the rest of the page leaves. Where that is too little, the other pairs move to the next page.
  if k.plot != none { context {
    let tall(body) = measure(block(width: 487pt, body)).height
    let room = 716pt - tall(masthead("links", blue, k.title, k.text, k.key)) - if n > 2 and k.twist == none { tall(matrix) + 28pt } else { 0pt } - 82pt
    if room < 130pt { plot(k.plot, height: 380pt); note(k.note); if k.twist == none { pagebreak(weak: true) } }
    else { block(above: 0pt, below: 0pt, height: 1fr, layout(size => { plot(k.plot, height: calc.min(size.height - 82pt, if k.twist == none { 250pt } else { 400pt })); note(k.note) })) }
  } }
  if k.twist != none {
    let t = k.twist
    pagebreak(weak: true)
    block(breakable: false, width: 100%)[
      == #t.title <twist>
      #grid(columns: (1fr, 1.75fr), column-gutter: 30pt,
        { text(size: 9pt, fill: body-ink, rich(t.text)); v(8pt); for g in t.groups { block(above: 0pt, below: 7pt, { box(baseline: -1.4pt, circle(radius: 2.8pt, fill: tones.at(g.tone))); h(7pt); text(size: 8.6pt, weight: 600, g.name) }) } },
        plot(t.plot, height: 210pt))
    ]
  }
  if k.cross != none { section({
    small-title(k.cross.title)
    set text(size: 8.8pt, number-width: "tabular")
    table(columns: (1.3fr, auto, ..k.cross.names.map(_ => 1fr)), stroke: none, inset: (x: 7pt, y: 8pt), column-gutter: 2pt, row-gutter: 2pt, align: (x, y) => if x == 0 { start + horizon } else { center + horizon },
      table.header([], [], ..k.cross.names.map(h => text(size: 7.8pt, weight: 600, h))),
      ..for r in k.cross.rows { (text(weight: 600, r.name), text(fill: soft, r.n)) + r.cells.map(c => table.cell(fill: pale(blue, c.share * 0.5 + 0.03), c.text)) })
    note[Each row adds up to 100%.]
  }) }
  if n > 2 { matrix }
}

#if s.groups != none {
  let g = s.groups
  opening("groups", "teal", g.title, g.text, key: g.key)
  block(breakable: false, width: 100%, {
    small-title[#g.value for each #g.by]
    figure(alt: g.alt, layout(size => {
      let (edge, room) = (100pt, 52pt)
      let w = size.width - edge - room
      let step = calc.min(270pt / g.rows.len(), 64pt)
      let h = step * g.rows.len()
      set text(size: 7.5pt, fill: soft)
      set align(start + top)
      block(width: size.width, height: h + 20pt, {
        for t in g.x { place(dx: edge + t.at * w, line(angle: 90deg, length: h, stroke: 0.5pt + rule)); place(dx: edge + t.at * w - 30pt, dy: h + 8pt, box(width: 60pt, align(center, t.label))) }
        for (i, r) in g.rows.enumerate() {
          let base = (i + 1) * step - 14pt
          let tone = if i == 0 { tones.teal } else { pale(tones.teal, 0.5) }
          let points = r.y.enumerate().map(((k, y)) => (edge + k / (r.y.len() - 1) * w, base - y * (step - 18pt)))
          if points.len() > 1 { place(curve(fill: clear(tone, 0.26), stroke: 0.9pt + tone, curve.move((edge, base)), ..points.map(p => curve.line(p)), curve.line((edge + w, base)))) } else { place(dx: edge, dy: base, line(length: w, stroke: 0.5pt + tone)) }
          for x in r.dots { place(dx: edge + x * w - 2.3pt, dy: base - 8.3pt, circle(radius: 2.3pt, fill: clear(tones.teal, 0.55))) }
          place(dx: edge + r.low * w, dy: base + 6pt, line(length: (r.high - r.low) * w, stroke: (paint: tone, thickness: 2.8pt, cap: "round")))
          place(dx: edge + r.mid * w - 3.4pt, dy: base + 2.6pt, circle(radius: 3.4pt, fill: ink, stroke: 1pt + white))
          place(dy: base - 15pt, box(width: edge - 12pt, { block(below: 5pt, text(size: 9pt, weight: 600, fill: ink, r.name)); r.n }))
          place(dx: edge + w, dy: base - 11pt, box(width: room, align(end, serif(17pt, fill: ink, r.label))))
        }
      })
    }))
    note(g.note)
  })
  if g.others != none { section[
    == What else sets the groups apart
    #{
      set text(size: 8.6pt, number-width: "tabular")
      let n = g.others.names.len()
      table(columns: (1.3fr, auto, ..range(n).map(_ => 1fr)), stroke: none, inset: (x: 7pt, y: 7pt), column-gutter: 2pt, row-gutter: 2pt, align: (x, y) => if x == 0 { start + horizon } else { center + horizon },
        table.header(..("Median", "All rows", ..g.others.names).enumerate().map(((i, h)) => text(size: 7.8pt, weight: if i > 1 { 600 } else { 400 }, fill: if i > 1 { ink } else { soft }, h))),
        ..for r in g.others.rows { (text(weight: 600, r.name), text(fill: soft, r.all)) + r.cells.map(c => table.cell(fill: if c.lean < 0 { pale(tones.rose, calc.min(-c.lean, 1) * 0.42 + 0.02) } else { pale(tones.teal, c.lean * 0.5 + 0.02) }, c.text)) })
    }
    #note[Teal is above the median of all rows, red is below it. The colour is full when the gap is as wide as the middle half of all rows.]
  ] }
}

#if s.space != none {
  let p = s.space
  opening("space", "blue", p.title, p.text)
  if p.file != "" { v(-22pt); block(above: 0pt, below: 0pt, width: 100%, figure(alt: p.main + " as a landscape over " + p.x + " and " + p.y + ". The table below gives its values.", image(p.file, width: 100%))); note(p.note) }
  section({
    small-title[Median #p.main, by #p.x and #p.y]
    set text(size: 8.8pt, number-width: "tabular")
    table(columns: (1.15fr, 1fr, 1fr, 1fr), stroke: none, inset: (x: 7pt, y: 9pt), column-gutter: 2pt, row-gutter: 2pt, align: (x, y) => if x == 0 { start + horizon } else { center + horizon },
      table.header([], ..p.across.map(h => text(size: 7.8pt, weight: 600)[#p.x #h])),
      ..for r in p.rows { (text(size: 7.8pt, weight: 600, r.name),) + r.cells.map(c => table.cell(fill: pale(blue, c.share * 0.5 + 0.04), { text(size: 11pt, weight: 600, c.text); linebreak(); text(size: 7.4pt, fill: body-ink, c.n) })) })
    note(p.tableNote)
  })
}

#if s.time != none {
  let t = s.time
  opening("time", "amber", t.title, t.text, key: t.key)
  plot(t.plot, height: 196pt)
  if t.outlook != "" { note(rich(t.outlook)) }
  v(20pt)
  if t.cycle != none {
    block(breakable: false, grid(columns: (1fr, 1.9fr), column-gutter: 34pt, stack(spacing: 19pt, ..t.facts.map(f => fact(f, size: 24pt))), { small-title(t.cycleTitle); plot(t.cycle, height: 140pt) }))
  } else { block(breakable: false, grid(columns: t.facts.map(_ => 1fr), column-gutter: 18pt, ..t.facts.map(f => fact(f, size: 24pt)))) }
}

#if s.model != none {
  let m = s.model
  opening("model", "violet", m.title, m.text, key: m.key)
  let board = {
    small-title[Which model did best]
    for r in m.board { meter(r.name, r.label, r.score, tone: if r.best { tones.violet } else { pale(tones.violet, 0.38) }, height: 5pt, strong: r.best) }
    note("Measured by " + m.measure + ".")
  }
  let needs = { small-title[What it leans on]; for (i, r) in m.needs.enumerate() { meter(r.name, r.label, r.share, tone: if i == 0 { tones.violet } else { pale(tones.violet, 0.38) }, height: 5pt, strong: i == 0) }; note(m.needsNote) }
  block(breakable: false, grid(columns: if m.needs.len() > 0 { (1fr, 1fr) } else { (1fr,) }, column-gutter: 34pt, board, ..if m.needs.len() > 0 { (needs,) }))
  if m.caution != "" { block(above: 22pt, card(fill: rgb("#fff7e8"), grid(columns: (auto, 1fr), column-gutter: 16pt, text(weight: 600, fill: rgb("#92400e"))[Watch out], text(fill: body-ink, rich(m.caution))))) }
  let pictures = (..if m.plot != none { ({ small-title[Predicted against actual]; plot(m.plot, height: 164pt); note[On the dashed line, the prediction is exactly right.] },) }, ..if m.effect != none { ({ small-title(m.effectTitle); plot(m.effect, height: 164pt); note(m.effectNote) },) })
  if pictures.len() > 0 { block(above: 26pt, breakable: false, grid(columns: if pictures.len() == 1 and m.plot == none { (1fr,) } else { (1fr, 1fr) }, column-gutter: 34pt, ..pictures)) }
}

#if s.families != none or s.odd.len() > 0 {
  if s.families != none {
    let f = s.families
    opening("families", "rose", f.title, f.text, key: f.key)
    block(breakable: false, grid(columns: (1.35fr, 1fr), column-gutter: 30pt, plot(f.plot, height: 236pt), { v(17pt); stack(spacing: 19pt, ..f.groups.map(g => block(stroke: (left: 2.6pt + tones.at(g.tone)), inset: (left: 12pt, y: 1pt), { block(below: 7pt, { text(weight: 600, g.name); h(7pt); text(size: 8.2pt, fill: soft, g.size) }); text(size: 9pt, fill: body-ink, tied(g.text)) }))) }))
  } else { opening("families", "rose", "A few rows stand apart", "No clear groups were found in the numbers, but these rows are unlike the others.") }
  if s.odd.len() > 0 { section[
    == Rows worth a second look
    #for o in s.odd { block(above: 0pt, below: 0pt, width: 100%, inset: (y: 7.5pt), stroke: (top: 0.5pt + rule), grid(columns: (66pt, 1fr), text(weight: 600, o.row), text(size: 9pt, fill: body-ink, tied(o.text)))) }
    #note[The most unusual rows, each with the two values that stand out most. SD is the standard deviation. Unusual is not the same as wrong.]
  ] }
}

#if s.gallery != none {
  opening("charts", "blue", s.gallery.title, s.gallery.text)
  // An odd one comes first, and every other page holds two
  let (items, odd) = (s.gallery.items, calc.rem(s.gallery.items.len(), 2))
  let pages = items.slice(odd).chunks(2)
  for (i, pair) in (if odd == 1 { (items.slice(0, 1),) + pages } else { pages }).enumerate() {
    if i > 0 { pagebreak() }
    block(above: 0pt, below: 0pt, width: 100%, height: 1fr, layout(size => {
      let set-chart(c, wide) = { small-title(c.title); figure(alt: c.title, image(c.file, width: wide)); if c.note != "" { note(c.note) } }
      let gaps = 30pt * (pair.len() - 1)
      let images = pair.map(c => measure(image(c.file, width: size.width)).height).sum()
      let words = pair.map(c => measure(width: size.width, set-chart(c, size.width)).height).sum() - images
      let wide = calc.min(1, (size.height - words - gaps) / images) * size.width
      for (k, c) in pair.enumerate() { block(breakable: false, above: if k == 0 { 0pt } else { 30pt }, below: 0pt, width: 100%, set-chart(c, wide)) }
    }))
  }
}

/* ================================================================== */
/* Preparation, next steps, reference                                  */
/* ================================================================== */
#pagebreak(weak: true)
#chapter("recipe", "How the table was prepared", s.recipeText)
#for (i, r) in s.recipe.enumerate() {
  block(breakable: false, above: 0pt, below: 0pt, width: 100%, inset: (y: 8pt), stroke: (top: 0.5pt + rule), grid(columns: (26pt, 1fr, auto), column-gutter: 8pt, align: horizon, serif(17pt, fill: if r.skipped { soft } else { blue }, str(i + 1)), text(fill: if r.skipped { soft } else { ink }, r.text), text(size: 8.2pt, fill: soft, r.rows)))
}

#if s.next.len() + s.questions.len() > 0 {
  chapter("next", "What to do next", if s.next.len() > 0 { "Steps that would improve the table, and questions only you can answer." } else { "The numbers raise these questions. Only you can answer them." })
  let steps = card(inset: 18pt, { text(weight: 600)[On the Prepare page]; for n in s.next { block(above: 15pt, below: 0pt, { block(below: 6pt, text(weight: 600, fill: deep(blue), n.title)); text(size: 8.8pt, fill: body-ink, n.text) }) } })
  let ask = for q in s.questions { block(above: 0pt, below: 0pt, width: 100%, inset: (y: 10pt), stroke: (top: 0.5pt + rule), { set par(leading: 0.4em); balanced(serif(16pt, q)) }) }
  if s.next.len() > 0 and s.questions.len() > 0 { block(breakable: false, grid(columns: (1fr, 1fr), column-gutter: 28pt, steps, ask)) } else if s.next.len() > 0 { steps } else { ask }
}

#pagebreak(weak: true)
#chapter("reference", "All the numbers", "For looking things up, and for checking what this report says.")
== Columns
#tidy(("Column", "Kind", "Stored as", "Filled cells", "Empty cells", "Different values"), s.tables.schema, (1.6fr, 1fr, 1fr, 1fr, 1fr, 1fr), text-columns: (0, 1, 2))
#if s.tables.numbers.len() > 0 [
  == Numbers
  #tidy(("Column", "Mean", "Std dev", "Lowest", "Lower quarter", "Median", "Upper quarter", "Highest", "Skewness", "Excess kurtosis"), s.tables.numbers, (1.7fr,) + (1fr,) * 9)
  == Outliers
  #tidy(("Column", "Lower limit", "Upper limit", "Values outside", "Over 3 SD from the mean"), s.tables.fences, (1.7fr, 1fr, 1fr, 1fr, 1.4fr))
  #note[The limits lie 1.5 times the width of the middle half beyond it (Tukey’s rule).]
]
#if s.tables.labels.len() > 0 [
  == Categories
  #tidy(("Column", "Values", "Most common"), s.tables.labels, (1.2fr, auto, 4.4fr), text-columns: (0, 2))
]
#if s.tables.links.len() > 0 [
  == Strongest links
  #tidy(("Column", "With", "Measure", "Strength", "Spearman", "p-value", "Rows"), s.tables.links, (1.3fr, 1.3fr, 1.5fr, auto, auto, auto, auto), text-columns: (0, 1, 2))
]

#if s.methods.len() > 0 {
  chapter("methods", "How it was worked out", "The methods behind each chapter, so that someone else can repeat them.")
  for m in s.methods { block(breakable: false, above: 0pt, below: 0pt, width: 100%, inset: (y: 9pt), stroke: (top: 0.5pt + rule), grid(columns: (112pt, 1fr), column-gutter: 16pt, text(weight: 600, m.name), text(size: 9pt, fill: body-ink, tied(m.text)))) }
}
#if s.terms.len() > 0 { section[
  == Words used in this report
  #halves(gutter: 30pt, s.terms.map(t => block(above: 0pt, below: 13pt, { block(below: 6pt, text(weight: 600, t.name)); text(size: 8.8pt, fill: body-ink, t.text) })))
] }
#block(above: 30pt, breakable: false, width: 100%, inset: (top: 14pt), stroke: (top: 0.9pt + ink), text(size: 8.4pt, fill: soft)[Made with MathOML EDA Studio, in the browser. The table itself was never uploaded.])
