/**
 * The scientific calculator: reads what was typed, works it out twice (ordinary numbers and 64 digits),
 * and describes the answer. `log` is base 10 here and `ln` is natural, as on a pocket calculator.
 */
import { all, create, type BigNumber, type MathJsInstance, type MathNode } from "mathjs";
import { integrate, rootsOf, slopeAt } from "./curve";

export type Angle = "deg" | "rad" | "grad";
export type NumberStyle = "auto" | "fix" | "sci" | "eng";

/** A name the visitor has given a value or a formula. `text` can be read back by the calculator. */
export interface Stored {
  name: string;
  text: string;
  /** the letters of a function, such as ["x"] for f(x) */
  args?: string[];
}

export type Kind = "real" | "complex" | "unit" | "matrix" | "truth" | "function" | "curve";

export interface Answer {
  ok: true;
  kind: Kind;
  input: string;
  /** the sum as LaTeX */
  tex: string;
  /** the answer in full, readable by the calculator */
  text: string;
  /** ordinary-precision value of a real answer */
  value?: number;
  /** the same to 64 digits, when every part of the sum can be worked out that precisely */
  precise?: BigNumber;
  complex?: { re: number; im: number };
  rows?: string[][];
  /** the roots of an equation rather than a list the visitor typed */
  roots?: boolean;
  /** what this line stores when it is entered */
  stores?: Stored;
  /** for kind "curve": the formula as a function of x */
  curve?: (x: number) => number;
}
export type Outcome = Answer | { ok: false; error: string; tex?: string };

type Node = MathNode & {
  type: string; name?: string; op?: string; value?: unknown; args?: Node[]; content?: Node; object?: Node;
  fn?: Node | string; params?: string[]; expr?: Node;
};
type Scope = Map<string, unknown>;

/* ------------------------------------------------------------------ */
/* The two engines                                                     */
/* ------------------------------------------------------------------ */

const TERMS = { number: 100_000, BigNumber: 2_000 };
const engines = new Map<string, MathJsInstance>();

function engine(angle: Angle, kind: "number" | "BigNumber"): MathJsInstance {
  const key = angle + kind;
  const made = engines.get(key);
  if (made) return made;
  const m = create(all, kind === "number" ? { number: "number" } : { number: "BigNumber", precision: 64 });
  // mathjs builds its functions on first use. Build them all now, so none picks up a replacement below
  for (const k of Object.keys(m)) void (m as unknown as Record<string, unknown>)[k];
  const M = m as any;
  const big = kind === "BigNumber";
  const pi = M.evaluate("pi");
  const turn = { deg: 180, rad: 0, grad: 200 }[angle];
  const old = Object.fromEntries(["sin", "cos", "asin", "acos", "atan", "atan2", "log", "log10", "factorial"].map((k) => [k, M[k]])) as Record<string, (...a: any[]) => any>;

  const isNumber = (v: any) => typeof v === "number" || M.isBigNumber(v);
  const into = (v: any) => {
    if (!M.isUnit(v)) return turn ? M.divide(M.multiply(v, pi), turn) : v;
    if (big) throw new Error("Units are converted in ordinary precision only");
    return v.toNumber("rad");
  };
  const outOf = (v: any) => (turn ? M.divide(M.multiply(v, turn), pi) : v);
  /** sin 180° is 0, not 1.2e-16 */
  const clean = (v: any) => (isNumber(v) && Number(M.abs(v)) < (big ? 1e-58 : 4e-16) ? (big ? M.bignumber(0) : 0) : v);
  const sin = (v: any) => clean(old.sin(into(v)));
  const cos = (v: any) => clean(old.cos(into(v)));
  const over = (name: string, top: any, bottom: any) => {
    if (isNumber(bottom) && Number(bottom) === 0) throw new Error(`${name} has no value at this angle.`);
    return M.divide(top, bottom);
  };
  const one = big ? M.bignumber(1) : 1;

  /** f as a function of the letter in a call such as integral(x^2, x, 0, 1) */
  const body = (args: Node[], scope: Scope, name: string) => {
    if (args.length < 2 || args[1].type !== "SymbolNode") throw new Error(`${name} needs a formula, then its letter, such as ${name}(x^2, x${name === "solve" ? "" : ", 1"}).`);
    const code = args[0].compile();
    const own: Scope = new Map();
    for (const k of scope.keys()) own.set(k, scope.get(k));
    const letter = args[1].name!;
    return (v: unknown) => {
      own.set(letter, v);
      return code.evaluate(own as any);
    };
  };
  const real = (f: (v: unknown) => unknown) => (x: number) => {
    const v = f(x);
    return typeof v === "number" ? v : NaN;
  };
  const rest = (args: Node[], scope: Scope, name: string, count: number) => {
    if (args.length !== count) throw new Error(`${name} takes ${count} parts, separated by commas.`);
    return args.slice(2).map((a) => a.compile().evaluate(scope as any));
  };
  const raw = (f: (args: Node[], m: unknown, scope: Scope) => unknown) => Object.assign(f, { rawArgs: true });
  const adding = (name: string, start: number, join: (a: any, b: any) => any) =>
    raw((args, _, scope) => {
      const f = body(args, scope, name);
      const [from, to] = rest(args, scope, name, 4).map(Number);
      if (!Number.isInteger(from) || !Number.isInteger(to)) throw new Error(`${name} counts from one whole number to another.`);
      if (to - from >= TERMS[kind]) throw new Error(`${name} can take up to ${TERMS.number.toLocaleString("en")} terms.`);
      let sum: any = big ? M.bignumber(start) : start;
      for (let k = from; k <= to; k++) sum = join(sum, f(big ? M.bignumber(k) : k));
      return sum;
    });
  const numeric = (f: (args: Node[], m: unknown, scope: Scope) => unknown) =>
    raw((args, lib, scope) => {
      if (big) throw new Error("Worked out in ordinary precision only");
      return f(args, lib, scope);
    });

  m.import({
    sin, cos,
    tan: (v: any) => over("tan", sin(v), cos(v)),
    sec: (v: any) => over("sec", one, cos(v)),
    csc: (v: any) => over("csc", one, sin(v)),
    cot: (v: any) => over("cot", cos(v), sin(v)),
    asin: (v: any) => outOf(old.asin(v)),
    acos: (v: any) => outOf(old.acos(v)),
    atan: (v: any) => outOf(old.atan(v)),
    atan2: (y: any, x: any) => outOf(old.atan2(y, x)),
    ln: (v: any) => old.log(v),
    log: (v: any, base?: any) => (base === undefined ? old.log10(v) : old.log(v, base)),
    factorial: (v: any) => {
      if (big && Number(v) > 3000) throw new Error("That factorial is too long to write out.");
      return old.factorial(v);
    },
    nCr: (n: any, r: any) => M.combinations(n, r),
    nPr: (n: any, r: any) => M.permutations(n, r),
    sumof: adding("sumof", 0, (a, b) => M.add(a, b)),
    prodof: adding("prodof", 1, (a, b) => M.multiply(a, b)),
    integral: numeric((args, _, scope) => {
      const f = real(body(args, scope, "integral"));
      const [a, b] = rest(args, scope, "integral", 4).map(Number);
      if (Number.isNaN(a) || Number.isNaN(b)) throw new Error("The two ends of an integral must be real numbers.");
      const whole = Number.isFinite(a) && Number.isFinite(b);
      // An endless range is folded onto −1 to 1 with x = t / (1 − t²)
      const g = whole ? f : (t: number) => {
        const y = f(t / (1 - t * t));
        return y === 0 ? 0 : (y * (1 + t * t)) / (1 - t * t) ** 2;
      };
      const fold = (v: number) => (whole ? v : v === Infinity ? 1 : v === -Infinity ? -1 : v === 0 ? 0 : (Math.sqrt(1 + 4 * v * v) - 1) / (2 * v));
      const [lo, hi] = [fold(a), fold(b)];
      const [rough, fine] = [integrate(g, lo, hi, 240), integrate(g, lo, hi, 720)];
      if (!Number.isFinite(fine) || Math.abs(fine - rough) > 1e-4 * (1 + Math.abs(fine))) throw new Error("This integral does not settle on a value over that range.");
      return Math.abs(fine) < 1e-14 ? 0 : +fine.toPrecision(13);
    }),
    slope: numeric((args, _, scope) => {
      const f = real(body(args, scope, "slope"));
      const x = Number(rest(args, scope, "slope", 3)[0]);
      const v = slopeAt(f, x, Math.max(1, Math.abs(x)));
      if (!Number.isFinite(v)) throw new Error("The formula has no slope there.");
      return Math.abs(v) < 1e-11 ? 0 : +v.toPrecision(10);
    }),
    solve: numeric((args, _, scope) => {
      let code = args[0];
      if (code.type === "OperatorNode" && code.op === "==") code = new M.OperatorNode("-", "subtract", code.args!.map((a) => new M.ParenthesisNode(a)));
      const f = real(body([code, ...args.slice(1)], scope, "solve"));
      const [lo, hi] = args.length === 4 ? rest(args, scope, "solve", 4).map(Number) : args.length === 2 ? [-100, 100] : rest(args, scope, "solve", 4).map(Number);
      const found = rootsOf(f, lo, hi, 6000);
      if (!found.length) throw new Error(`No real solution between ${short(lo)} and ${short(hi)}.`);
      if (found.length > 40) throw new Error(`More than 40 solutions between ${short(lo)} and ${short(hi)}. Give a shorter range, such as solve(…, x, 0, 10).`);
      return M.matrix(found.map((v) => +v.toPrecision(13)));
    }),
  }, { override: true });
  engines.set(key, m);
  return m;
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** What was typed, in the spelling the engine reads. Brackets left open are closed. */
export function tidy(raw: string): string {
  let s = raw.trim()
    .replace(/[−–—]/g, "-").replace(/[×·∗]/g, "*").replace(/÷/g, "/").replace(/\*\*/g, "^")
    .replace(/π/g, "pi").replace(/∞/g, "Infinity").replace(/≤/g, "<=").replace(/≥/g, ">=")
    .replace(/∛\s*(\d+(?:\.\d+)?)/g, "cbrt($1)").replace(/∛/g, "cbrt")
    .replace(/√\s*(\d+(?:\.\d+)?)/g, "sqrt($1)").replace(/√/g, "sqrt")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => `^${[...m].map((c) => RAISED.indexOf(c)).join("")}`)
    .replace(/\barc(sin|cos|tan)\b/g, "a$1")
    .replace(/(\d),(?=\d{3}(?!\d))(?![^(]*\))/g, "$1") // 1,250,000 outside a call
    .replace(/°/g, " deg");
  let open = 0;
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "[") open++;
    if (c === ")" || c === "]") open--;
    // Inside a call an equals sign asks a question: solve(x^2 = 2, x)
    out += c === "=" && open > 0 && !/[=<>!]/.test(s[i - 1] ?? "") && s[i + 1] !== "=" ? "==" : c;
  }
  s = out;
  const ends: string[] = [];
  for (const c of s) {
    if (c === "(") ends.push(")");
    else if (c === "[") ends.push("]");
    else if (c === ")" || c === "]") ends.pop();
  }
  s += ends.reverse().join("");
  // An equation on its own line is solved for x
  const eq = s.match(/^([^=]+[^=<>!])=([^=].*)$/);
  if (eq && /\bx\b|\dx\b/.test(s) && !/^\s*[A-Za-z]\w*\s*(\([\w\s,]*\)\s*)?$/.test(eq[1])) return `solve(${eq[1]}==${eq[2]}, x)`;
  return s;
}

const FIXED = new Set(["pi", "e", "i", "Ans", "tau", "Infinity", "true", "false"]);

function friendly(message: string): string {
  const name = message.match(/Undefined (?:symbol|function) (\S+)/)?.[1];
  if (name) return `“${name}” has no value yet. Store one with ${name} = 5.`;
  if (/Unexpected end|Value expected|Parenthesis|Unexpected|Syntax|expected/i.test(message)) return "Something is missing or out of place in this line.";
  if (/Units do not match/i.test(message)) return "These units measure different things, so they can't be combined.";
  if (/Dimension mismatch|must be square|Matrix/i.test(message)) return "These matrices don't fit together for this.";
  if (/Cannot convert|Unexpected type|Too (few|many) arguments/i.test(message)) return "A function here was given something it can't use.";
  return message.replace(/\s*\(char \d+\)/, "");
}

/** Every stored name, ready for one engine. A name this engine cannot hold is left out. */
function scopeOf(m: MathJsInstance, stored: Stored[]): Scope {
  const scope: Scope = new Map();
  for (const s of stored) {
    try {
      m.evaluate(s.args ? `${s.name}(${s.args.join(", ")}) = ${s.text}` : `${s.name} = ${s.text}`, scope as never);
    } catch { /* an ordinary-precision-only formula in the 64-digit engine */ }
  }
  return scope;
}

/** Whether x is left open, which makes the line a curve. The letter of a sum or integral does not count. */
function leavesX(node: Node): boolean {
  if (node.type === "SymbolNode") return node.name === "x";
  if (node.type === "FunctionNode") {
    const args = node.args ?? [];
    const call = (node.fn as Node).name ?? "";
    if (/^(sumof|prodof|integral|slope|solve)$/.test(call)) return args.some((a, i) => i > 1 && leavesX(a)) || (args[1]?.name !== "x" && !!args[0] && leavesX(args[0]));
    return args.some(leavesX);
  }
  let found = false;
  node.forEach((n) => { found ||= leavesX(n as Node); });
  return found;
}

export function calculate(raw: string, angle: Angle, stored: Stored[]): Outcome | null {
  if (!raw.trim()) return null;
  const m = engine(angle, "number");
  const source = tidy(raw);
  let node: Node;
  try {
    node = m.parse(source) as Node;
  } catch (e) {
    return { ok: false, error: friendly((e as Error).message) };
  }
  const tex = texOf(node, angle);
  const fail = (error: string): Outcome => ({ ok: false, error, tex });
  const base = { ok: true as const, input: raw.trim(), tex };
  const scope = scopeOf(m, stored);
  try {
    let name: string | undefined;
    if (node.type === "FunctionAssignmentNode") {
      if (FIXED.has(node.name!)) return fail(`“${node.name}” is taken. Choose another name.`);
      const text = node.expr!.toString();
      return { ...base, kind: "function", text, stores: { name: node.name!, args: node.params!, text } };
    }
    if (node.type === "AssignmentNode") {
      if (node.object?.type !== "SymbolNode") return fail("Only a name can stand on the left of =.");
      name = node.object.name!;
      if (FIXED.has(name)) return fail(`“${name}” is taken. Choose another name.`);
      node = node.value as Node;
    }
    if (!name && !scope.has("x") && leavesX(node)) {
      const code = node.compile();
      const at = new Map(scope);
      const curve = (x: number) => {
        try {
          at.set("x", x);
          const v = code.evaluate(at as never);
          return typeof v === "number" ? v : NaN;
        } catch {
          return NaN;
        }
      };
      // Try it once in the open, so that a mistake is reported and not drawn as an empty chart
      try {
        code.evaluate(new Map([...scope, ["x", 0.7310585]]) as never);
      } catch (e) {
        if (/Undefined|arguments|type/i.test((e as Error).message)) throw e;
      }
      return { ...base, kind: "curve", text: node.toString(), curve };
    }

    const v = node.evaluate(scope as never) as unknown;
    const answer = (kind: Kind, text: string, more: Partial<Answer> = {}): Answer => ({ ...base, kind, text, stores: name ? { name, text } : undefined, ...more });
    if (typeof v === "number") {
      let precise: BigNumber | undefined;
      try {
        const b = engine(angle, "BigNumber");
        const p = b.evaluate(node.toString({ parenthesis: "keep" }), scopeOf(b, stored) as never) as unknown;
        if (b.isBigNumber(p) && p.isFinite()) {
          const n = p.toNumber();
          if (!Number.isFinite(v) || Math.abs(n - v) <= 1e-9 * Math.max(1e-6, Math.abs(v))) precise = p;
        }
      } catch { /* this sum has no 64-digit answer */ }
      if (Number.isNaN(v)) return fail("This has no value, as 0 ÷ 0 has none.");
      if (!Number.isFinite(v) && !precise) return fail(/Infinity/.test(source) ? "The answer is endless (∞)." : "Too large to write, or a division by zero.");
      const text = precise ? plain(precise) : String(v);
      return answer("real", text, { value: precise && precise.abs().lt(1e300) ? precise.toNumber() : v, precise });
    }
    if (m.isComplex(v)) {
      const [re, im] = [v.re, v.im].map((q) => (Math.abs(q) < 1e-15 * Math.max(1, Math.hypot(v.re, v.im)) ? 0 : q));
      if (!Number.isFinite(re) || !Number.isFinite(im)) return fail("This has no value.");
      if (im === 0) return answer("real", String(re), { value: re });
      return answer("complex", `${re} ${im < 0 ? "-" : "+"} ${Math.abs(im)}i`, { complex: { re, im } });
    }
    if (m.isUnit(v)) return answer("unit", m.format(v, { precision: 15 }));
    if (m.isMatrix(v) || Array.isArray(v)) {
      const list = (m.isMatrix(v) ? v.toArray() : v) as unknown[];
      const roots = node.type === "FunctionNode" && (node.fn as Node).name === "solve";
      const rows = (Array.isArray(list[0]) ? (list as unknown[][]) : [list]).map((r) => r.map((c) => m.format(c, { precision: roots ? 13 : 8 })));
      return answer("matrix", m.format(v, { precision: 14 }), { rows, roots });
    }
    if (typeof v === "boolean") return answer("truth", String(v));
    if (typeof v === "function") return fail("This function needs something in brackets after it.");
    return fail("This line doesn't come to a number.");
  } catch (e) {
    return fail(friendly((e as Error).message));
  }
}

/* ------------------------------------------------------------------ */
/* Writing numbers                                                     */
/* ------------------------------------------------------------------ */

const plain = (b: BigNumber) => b.toSignificantDigits(50).toString();
const short = (v: number) => String(+v.toPrecision(8)).replace("-", "−");

export interface Written {
  digits: string;
  /** power of ten after the digits, if any */
  power?: number;
}

const group = (s: string) => {
  const [whole, part] = s.split(".");
  const sign = whole.startsWith("-") ? "−" : "";
  const w = whole.replace("-", "").replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
  return sign + w + (part ? `.${part}` : "");
};

/** "5.1e+5 eV" as "5.1 × 10⁵ eV" */
export const unitText = (text: string) => text.replace(/^(-?[\d.]+)(?:e([+-]?\d+))?/, (_, d, p) => writtenText(write({ value: Number(p ? `${d}e${p}` : d) }, "auto", 6)));

/** Builds both engines ahead of the first sum, so that typing never waits for them. */
export function warmUp(angle: Angle) {
  engine(angle, "number");
  engine(angle, "BigNumber");
}

/** A real number in the chosen style. `places` is decimals for fix, and digits after the point otherwise. */
export function write(a: Pick<Answer, "value" | "precise">, style: NumberStyle, places: number): Written {
  const M = engine("rad", "BigNumber");
  const b = a.precise ?? M.bignumber(String(a.value ?? 0));
  if (b.isZero()) return { digits: style === "auto" ? "0" : (0).toFixed(places) };
  const size = b.abs();
  if (style === "fix" && size.lt(1e21)) return { digits: group(b.toFixed(places)) };
  if (style === "auto" && b.isInteger() && size.lt(1e21)) return { digits: group(b.toFixed()) };
  const r = style === "auto" ? b.toSignificantDigits(12) : b.toSignificantDigits(places + 1);
  if (style === "auto" && r.abs().gte(1e-6) && r.abs().lt(1e15)) return { digits: group(r.toFixed()) };
  if (style === "eng") {
    const sci = b.toSignificantDigits(Math.max(places + 1, 3));
    const p = Math.floor(sci.e / 3) * 3;
    return { digits: group(sci.div(M.bignumber(10).pow(p)).toFixed(Math.max(0, places - (sci.e - p)))), power: p };
  }
  const [digits, p] = (style === "auto" ? r.toExponential() : r.toExponential(places)).split("e");
  return { digits: digits.replace("-", "−"), power: Number(p) };
}

const UP: Record<string, string> = { "-": "⁻", ...Object.fromEntries([...RAISED].map((c, i) => [String(i), c])) };
export const writtenText = (w: Written) => w.digits + (w.power === undefined ? "" : ` × 10${[...String(w.power)].map((c) => UP[c]).join("")}`);

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** v as a fraction with a small bottom, or null */
function fraction(v: number, most = 1000): [number, number] | null {
  const a = Math.abs(v);
  if (!(a < 1e9)) return null;
  for (let d = 1; d <= most; d++) {
    const n = Math.round(a * d);
    if (Math.abs(a * d - n) <= 4e-15 * d * Math.max(a, 1e-3) + 1e-15 * n) return n ? [Math.sign(v) * n, d] : null;
  }
  return null;
}

/** The exact form of a decimal, such as √3/2, 5π/6 or 7/12. Null when there is none to show. */
export function exactTex(v: number): string | null {
  if (!Number.isFinite(v) || v === 0 || Number.isInteger(v)) return null;
  const sign = v < 0 ? "-" : "";
  const put = (n: number, d: number, by = "") => {
    const top = by ? `${n === 1 ? "" : n}${by}` : String(n);
    return sign + (d === 1 ? top : `\\frac{${top}}{${d}}`);
  };
  const a = Math.abs(v);
  const f = fraction(a);
  if (f) return f[1] === 1 ? null : put(f[0], f[1]);
  const p = fraction(a / Math.PI, 360);
  if (p && p[0] < 1e5) return put(p[0], p[1], "\\pi");
  const s = fraction(a * a, 400);
  if (s && s[0] < 1e5) {
    // √(n/d) = √(nd)/d, with every square taken out of the root
    let [out, left] = [1, s[0] * s[1]];
    for (let q = 2; q * q <= left; q++) while (left % (q * q) === 0) [out, left] = [out * q, left / (q * q)];
    const g = gcd(out, s[1]);
    return put(out / g, s[1] / g, `\\sqrt{${left}}`);
  }
  return null;
}

export interface Form {
  label: string;
  tex?: string;
  text: string;
}

/** Alternatives offered for each kind of measurement. */
const SWAPS = [["m", "km", "cm", "ft", "inch", "mile"], ["kg", "g", "lb", "oz"], ["s", "minute", "hour", "day"], ["m/s", "km/h", "mile/h"], ["J", "kJ", "kWh", "eV"], ["N", "lbf"], ["W", "kW", "hp"], ["Pa", "kPa", "bar", "atm", "psi"], ["m^2", "hectare", "acre", "sqft"], ["m^3", "L", "mL", "gallon"], ["degC", "degF", "K"], ["deg", "rad", "grad"], ["B", "kB", "MB", "GB"]];

/** The same answer written in other ways. */
export function formsOf(a: Answer, angle: Angle): Form[] {
  const out: Form[] = [];
  const add = (label: string, text: string, tex?: string) => out.push({ label, text, tex });
  const n = (v: number) => writtenText(write({ value: v }, "auto", 6));
  if (a.kind === "real") {
    const v = a.value!;
    const exact = exactTex(v);
    if (exact) {
      add("Exact", exact.replace(/\\frac\{(.+)\}\{(\d+)\}/, "$1/$2").replace(/\\sqrt\{(\d+)\}/, "sqrt($1)").replace("\\pi", " pi").trim(), exact);
      const f = fraction(v);
      if (f && Math.abs(f[0]) > f[1]) {
        const whole = Math.trunc(f[0] / f[1]);
        const left = Math.abs(f[0] % f[1]);
        add("Mixed number", `${whole} ${left}/${f[1]}`, `${whole}\\,\\frac{${left}}{${f[1]}}`);
      }
    }
    if (v !== 0) {
      add("Scientific", writtenText(write(a, "sci", 6)));
      if (Math.abs(v) >= 1e3 || Math.abs(v) < 0.1) add("Engineering", writtenText(write(a, "eng", 5)));
    }
    if (a.precise && !a.precise.isInteger() && a.precise.toSignificantDigits(50).precision() > 14) add("50 digits", plain(a.precise));
    if (a.precise?.isInteger() && a.precise.abs().gte(1e21) && a.precise.abs().lt(1e60)) add("All digits", group(a.precise.toFixed()));
    if (Number.isSafeInteger(v) && v > 1 && v <= 1e12) {
      const parts: string[] = [];
      let [left, divisors] = [v, 1];
      for (let p = 2; p * p <= left; p += p === 2 ? 1 : 2) {
        let k = 0;
        while (left % p === 0) [left, k] = [left / p, k + 1];
        if (k) parts.push(k === 1 ? `${p}` : `${p}^{${k}}`);
        divisors *= k + 1;
      }
      if (left > 1) {
        parts.push(`${left}`);
        divisors *= 2;
      }
      const prime = divisors === 2;
      add(prime ? "Prime factors" : `Prime factors (${divisors} divisors)`, prime ? "a prime number" : parts.join(" * ").replace(/[{}]/g, ""), prime ? undefined : parts.join("\\cdot "));
    }
    if (Number.isSafeInteger(v) && v >= 0 && v < 2 ** 32) {
      add("Hexadecimal", `0x${v.toString(16).toUpperCase()}`);
      add("Binary", `0b${v.toString(2)}`);
      add("Octal", `0o${v.toString(8)}`);
    } else if (!Number.isInteger(v) && Math.abs(v) < 1e6) {
      if (Math.abs(v) <= 2) add("Percent", `${n(v * 100)}%`);
      if (angle === "deg") {
        const total = Math.round(Math.abs(v) * 36000) / 10;
        add("Degrees, minutes, seconds", `${v < 0 ? "−" : ""}${Math.floor(total / 3600)}° ${Math.floor((total % 3600) / 60)}′ ${+(total % 60).toFixed(1)}″`);
      }
    }
    if (v !== 0 && Math.abs(v) <= 1e5) {
      if (angle === "deg") add("As degrees, in radians", n((v * Math.PI) / 180));
      if (angle === "rad") add("As radians, in degrees", `${n((v * 180) / Math.PI)}°`);
    }
  } else if (a.complex) {
    const { re, im } = a.complex;
    const t = Math.atan2(im, re);
    add("Size", n(Math.hypot(re, im)), exactTex(Math.hypot(re, im)) ?? undefined);
    add("Direction", `${n((t * 180) / Math.PI)}° = ${n(t)} rad`);
    add("Polar", `${n(Math.hypot(re, im))} ∠ ${n((t * 180) / Math.PI)}°`);
    add("Conjugate", complexText({ re, im: -im }));
  } else if (a.kind === "unit") {
    const m = engine(angle, "number");
    const u = m.evaluate(a.text);
    for (const unit of SWAPS.find((g) => { try { return u.equalBase(m.unit(g[0])); } catch { return false; } }) ?? []) {
      try {
        add(unit, `${n(+u.toNumber(unit).toPrecision(10))} ${unit}`);
      } catch { /* leave this one out */ }
    }
  } else if (a.kind === "matrix" && !a.roots && a.rows) {
    add("Size", `${a.rows.length} × ${a.rows[0].length}`);
    const m = engine(angle, "number");
    for (const [label, f] of [["Determinant", "det"], ["Trace", "trace"], ["Total", "sum"], ["Average", "mean"]] as const) {
      if ((label === "Determinant" || label === "Trace") && (a.rows.length !== a.rows[0].length || a.rows.length < 2)) continue;
      try {
        add(label, n(Number(m.evaluate(`${f}(${a.text})`))));
      } catch { /* leave this one out */ }
    }
  }
  return out;
}

export function complexText({ re, im }: { re: number; im: number }): string {
  const n = (v: number) => writtenText(write({ value: v }, "auto", 6));
  const side = Math.abs(im) === 1 ? "i" : `${n(Math.abs(im))}i`;
  return re === 0 ? (im < 0 ? "−" : "") + side : `${n(re)} ${im < 0 ? "−" : "+"} ${side}`;
}

/* ------------------------------------------------------------------ */
/* LaTeX                                                               */
/* ------------------------------------------------------------------ */

export const CONSTANTS = [
  { name: "speedOfLight", tex: "c", label: "Speed of light" },
  { name: "gravity", tex: "g", label: "Gravity on Earth" },
  { name: "gravitationConstant", tex: "G", label: "Gravitational constant" },
  { name: "planckConstant", tex: "h", label: "Planck constant" },
  { name: "elementaryCharge", tex: "q_e", label: "Elementary charge" },
  { name: "electronMass", tex: "m_e", label: "Electron mass" },
  { name: "protonMass", tex: "m_p", label: "Proton mass" },
  { name: "neutronMass", tex: "m_n", label: "Neutron mass" },
  { name: "avogadro", tex: "N_A", label: "Avogadro constant" },
  { name: "boltzmann", tex: "k_B", label: "Boltzmann constant" },
  { name: "gasConstant", tex: "R", label: "Gas constant" },
  { name: "faraday", tex: "F", label: "Faraday constant" },
  { name: "electricConstant", tex: "\\varepsilon_0", label: "Electric constant" },
  { name: "magneticConstant", tex: "\\mu_0", label: "Magnetic constant" },
  { name: "stefanBoltzmann", tex: "\\sigma", label: "Stefan–Boltzmann constant" },
  { name: "bohrRadius", tex: "a_0", label: "Bohr radius" },
  { name: "rydberg", tex: "R_\\infty", label: "Rydberg constant" },
  { name: "atm", tex: "\\mathrm{atm}", label: "Standard atmosphere" },
] as const;

export const constantValue = (name: string) => {
  const m = engine("rad", "number");
  return m.format(m.evaluate(name), { precision: 7 }).replace(/e([+-]?)(\d+)/, (_, s, d) => ` × 10${s === "-" ? "⁻" : ""}${[...d].map((c: string) => UP[c]).join("")}`);
};

const NAMES: Record<string, string> = { sin: "\\sin", cos: "\\cos", tan: "\\tan", sec: "\\sec", csc: "\\csc", cot: "\\cot", asin: "\\sin^{-1}", acos: "\\cos^{-1}", atan: "\\tan^{-1}", sinh: "\\sinh", cosh: "\\cosh", tanh: "\\tanh", asinh: "\\sinh^{-1}", acosh: "\\cosh^{-1}", atanh: "\\tanh^{-1}", ln: "\\ln", erf: "\\operatorname{erf}", gcd: "\\gcd", lcm: "\\operatorname{lcm}" };

function texOf(node: Node, angle: Angle): string {
  const handler = (n: Node, options: object): string | undefined => {
    const t = (a: Node) => (a as MathNode).toTex(options);
    if (n.type === "ConstantNode" && typeof n.value === "number") {
      if (!Number.isFinite(n.value)) return n.value < 0 ? "-\\infty" : "\\infty";
      const w = write({ value: n.value }, "auto", 6);
      const s = w.digits.replace(/\u202f/g, "\\,").replace("−", "-") + (w.power === undefined ? "" : `\\times 10^{${w.power}}`);
      return n.value < 0 ? `\\left(${s}\\right)` : s;
    }
    if (n.type === "SymbolNode") {
      const c = CONSTANTS.find((q) => q.name === n.name);
      if (c) return c.tex;
      if (n.name === "Infinity") return "\\infty";
      if (n.name === "Ans") return "\\mathrm{Ans}";
      if (n.name === "deg") return "^{\\circ}";
      return undefined;
    }
    if (n.type === "RelationalNode" || (n.type === "OperatorNode" && n.op === "==")) return n.op === "==" ? `${t(n.args![0])} = ${t(n.args![1])}` : undefined;
    if (n.type !== "FunctionNode") return undefined;
    const name = (n.fn as Node).name ?? "";
    const args = n.args ?? [];
    const inside = args.map(t).join(",\\,");
    if (NAMES[name]) return `${NAMES[name]}\\left(${inside}${angle === "deg" && /^(sin|cos|tan|sec|csc|cot)$/.test(name) && args[0]?.type === "ConstantNode" ? "^{\\circ}" : ""}\\right)`;
    if (name === "log" || name === "log10" || name === "log2") return `\\log_{${name === "log2" ? 2 : args[1] ? t(args[1]) : 10}}\\left(${args[0] ? t(args[0]) : ""}\\right)`;
    if (name === "cbrt" && args[0]) return `\\sqrt[3]{${t(args[0])}}`;
    if (name === "nthRoot" && args[1]) return `\\sqrt[${t(args[1])}]{${t(args[0])}}`;
    if (name === "nCr" && args[1]) return `\\binom{${t(args[0])}}{${t(args[1])}}`;
    if (name === "nPr" && args[1]) return `{}^{${t(args[0])}}P_{${t(args[1])}}`;
    if (args.length === 4 && (name === "sumof" || name === "prodof")) return `\\${name === "sumof" ? "sum" : "prod"}_{${t(args[1])}=${t(args[2])}}^{${t(args[3])}}\\left(${t(args[0])}\\right)`;
    if (args.length === 4 && name === "integral") return `\\int_{${t(args[2])}}^{${t(args[3])}} ${t(args[0])}\\,d${t(args[1])}`;
    if (args.length === 3 && name === "slope") return `\\left.\\frac{d}{d${t(args[1])}}\\left(${t(args[0])}\\right)\\right|_{${t(args[1])}=${t(args[2])}}`;
    if (name === "solve" && args[1]) return `${t(args[0])}${args[0].op === "==" ? "" : " = 0"}`;
    return undefined;
  };
  try {
    return (node as MathNode).toTex({ parenthesis: "keep", handler } as object).replace(/~\^\{\\circ\}/g, "^{\\circ}").replace(/:=/g, "=");
  } catch {
    return node.toString();
  }
}

/* ------------------------------------------------------------------ */
/* Working                                                             */
/* ------------------------------------------------------------------ */

export interface WorkStep {
  title: string;
  tex: string;
}

const DOING: Record<string, string> = { "+": "Add", "-": "Subtract", "*": "Multiply", "/": "Divide", "^": "Work out the power", "!": "Work out the factorial", mod: "Take the remainder" };

/** One operation per line, innermost first. Empty for answers that are not real numbers. */
export function workingOf(a: Answer, angle: Angle, stored: Stored[]): WorkStep[] {
  if (a.kind !== "real") return [];
  const m = engine(angle, "number");
  const scope = scopeOf(m, stored);
  let node = m.parse(tidy(a.input)) as Node;
  if (node.type === "AssignmentNode") node = node.value as Node;
  const out: WorkStep[] = [];
  const settled = (n: Node): boolean => n.type === "ConstantNode" || (n.type === "SymbolNode" && /^(pi|e|tau|phi)$/.test(n.name!)) || (n.type === "ParenthesisNode" && settled(n.content!)) || (n.type === "OperatorNode" && n.op === "-" && n.args!.length === 1 && n.args![0].type === "ConstantNode");

  let filled = false;
  const letters = (n: Node): Node => {
    if (n.type === "FunctionNode" && /^(sumof|prodof|integral|slope|solve)$/.test((n.fn as Node).name ?? "")) return n;
    if (n.type === "SymbolNode" && typeof scope.get(n.name!) === "number") {
      filled = true;
      return new m.ConstantNode(scope.get(n.name!) as number) as unknown as Node;
    }
    return n.map(((c: MathNode) => letters(c as Node)) as never) as Node;
  };
  node = letters(node);
  if (filled) out.push({ title: "Put in the stored values", tex: texOf(node, angle) });

  for (let round = 0; round < 40 && !settled(node); round++) {
    let title = "";
    let bad = false;
    const step = (n: Node): Node => {
      if (title || bad || settled(n)) return n;
      if (n.type === "ParenthesisNode") {
        const inner = step(n.content!);
        return settled(inner) && inner.type === "ConstantNode" ? inner : (new m.ParenthesisNode(inner) as unknown as Node);
      }
      const call = n.type === "FunctionNode" ? ((n.fn as Node).name ?? "") : "";
      const whole = /^(sumof|prodof|integral|slope|solve)$/.test(call);
      if ((n.type !== "OperatorNode" && n.type !== "FunctionNode") || (!whole && !n.args!.every(settled))) return n.map(((c: MathNode) => step(c as Node)) as never) as Node;
      const v = n.evaluate(scope as never) as unknown;
      if (typeof v !== "number" || !Number.isFinite(v)) {
        bad = true;
        return n;
      }
      title = call ? ({ sumof: "Add up the terms", prodof: "Multiply the terms", integral: "Work out the integral", slope: "Work out the slope", sqrt: "Take the square root", cbrt: "Take the cube root" }[call] ?? `Work out ${call}`) : n.args!.length === 1 && n.op === "-" ? "Change the sign" : (DOING[n.op!] ?? "Work this out");
      return new m.ConstantNode(v) as unknown as Node;
    };
    node = step(node);
    if (bad) return [];
    if (!title) break;
    const tex = texOf(node, angle);
    out.push({ title, tex: node.type === "ConstantNode" ? tex.replace(/^\\left\((.*)\\right\)$/, "$1") : tex });
  }
  return out;
}
