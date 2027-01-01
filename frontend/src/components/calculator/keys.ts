import type { MathKey } from "@/components/surface/parts";

/** The keys of each pad: what a key shows, what it types, and how far back from the end the cursor goes. */
export const PADS = [
  { id: "main", label: "Functions" },
  { id: "calc", label: "Calculus" },
  { id: "more", label: "More" },
  { id: "units", label: "Units" },
  { id: "consts", label: "Constants" },
] as const;
export type Pad = (typeof PADS)[number]["id"];

export const MAIN: MathKey[] = [
  ["sin", "sin()", 1], ["cos", "cos()", 1], ["tan", "tan()", 1], ["x²", "^2", 0], ["√", "√()", 1], ["|x|", "abs()", 1],
  ["sin⁻¹", "asin()", 1], ["cos⁻¹", "acos()", 1], ["tan⁻¹", "atan()", 1], ["x³", "^3", 0], ["∛", "∛()", 1], ["1/x", "^(-1)", 0],
  ["ln", "ln()", 1], ["log", "log()", 1], ["logₐ", "log(, )", 3], ["xʸ", "^", 0], ["ʸ√x", "nthRoot(, )", 3], ["n!", "!", 0],
  ["eˣ", "e^()", 1], ["10ˣ", "10^()", 1], ["×10ˣ", "×10^", 0], ["nCr", "nCr(, )", 3], ["nPr", "nPr(, )", 3], ["mod", " mod ", 0],
  ["π", "π", 0], ["e", "e", 0], ["i", "i", 0], ["x", "x", 0], [",", ", ", 0], ["=", " = ", 0],
];

export const MORE: MathKey[] = [
  ["sinh", "sinh()", 1], ["cosh", "cosh()", 1], ["tanh", "tanh()", 1], ["sinh⁻¹", "asinh()", 1], ["cosh⁻¹", "acosh()", 1], ["tanh⁻¹", "atanh()", 1],
  ["gcd", "gcd(, )", 3], ["lcm", "lcm(, )", 3], ["round", "round()", 1], ["floor", "floor()", 1], ["ceil", "ceil()", 1], ["random", "random()", 0],
  ["mean", "mean()", 1], ["median", "median()", 1], ["st. dev", "std()", 1], ["var", "variance()", 1], ["max", "max()", 1], ["min", "min()", 1],
  ["[ ]", "[]", 1], [";", "; ", 0], ["det", "det()", 1], ["inverse", "inv()", 1], ["transp.", "transpose()", 1], ["Γ", "gamma()", 1],
  ["AND", "bitAnd(, )", 3], ["OR", "bitOr(, )", 3], ["XOR", "bitXor(, )", 3], ["0x", "0x", 0], ["0b", "0b", 0], ["°", "°", 0],
];

export const UNITS: MathKey[] = [
  ["m", " m", 0], ["km", " km", 0], ["cm", " cm", 0], ["mile", " mile", 0], ["ft", " ft", 0], ["inch", " inch", 0],
  ["kg", " kg", 0], ["g", " g", 0], ["lb", " lb", 0], ["oz", " oz", 0], ["litre", " L", 0], ["gallon", " gallon", 0],
  ["s", " s", 0], ["min", " minute", 0], ["hour", " hour", 0], ["day", " day", 0], ["km/h", " km/h", 0], ["m/s", " m/s", 0],
  ["J", " J", 0], ["kWh", " kWh", 0], ["eV", " eV", 0], ["N", " N", 0], ["W", " W", 0], ["hp", " hp", 0],
  ["Pa", " Pa", 0], ["bar", " bar", 0], ["°C", " degC", 0], ["°F", " degF", 0], ["K", " K", 0], ["to →", " to ", 0],
];

export const CALCULUS: { tex: string; name: string; note: string; add: string; back: number }[] = [
  { tex: "\\int_a^b", name: "Integral", note: "formula, letter, from, to", add: "integral(, x, 0, 1)", back: 10 },
  { tex: "\\frac{d}{dx}", name: "Slope at a point", note: "formula, letter, where", add: "slope(, x, 1)", back: 7 },
  { tex: "\\sum", name: "Sum", note: "formula, letter, from, to", add: "sumof(, k, 1, 10)", back: 11 },
  { tex: "\\prod", name: "Product", note: "formula, letter, from, to", add: "prodof(, k, 1, 10)", back: 11 },
  { tex: "x=?", name: "Solve", note: "equation, letter, from, to", add: "solve( = 0, x, -100, 100)", back: 21 },
  { tex: "f(x)", name: "Your own function", note: "then use it as f(3)", add: "f(x) = ", back: 0 },
  { tex: "\\infty", name: "Infinity", note: "as the end of an integral", add: "∞", back: 0 },
  { tex: "\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}", name: "Matrix", note: "; starts a new row", add: "[1, 2; 3, 4]", back: 0 },
];

export const TRY: { sum: string; note: string }[] = [
  { sum: "sin(60) + √(3)", note: "An exact answer, with every step" },
  { sum: "x^2 - 3x = 10", note: "Type an equation to solve it" },
  { sum: "x*sin(x/40)", note: "Leave x open to see the curve" },
  { sum: "integral(e^(-x^2), x, -∞, ∞)", note: "An integral with endless ends" },
  { sum: "72 km/h to m/s", note: "Convert units as you go" },
  { sum: "200 + 15%", note: "Percent the way shops use it" },
  { sum: "[2, 1; 5, 3]^-1", note: "Turn a matrix around" },
];
