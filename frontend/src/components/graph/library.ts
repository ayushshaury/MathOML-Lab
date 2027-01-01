import type { Paper } from "./paint";
import type { Range } from "./plane";

/** Ready-made graphs for the 2D Graphing Calculator. */
export interface Ready {
  name: string;
  kind: "curves" | "waves" | "shapes" | "regions" | "sliders";
  lines: string[];
  view: Range;
  /** one unit as long across as it is up, so circles look round */
  equal?: boolean;
  paper?: Paper;
  /** number the x axis in parts of π */
  pi?: boolean;
  values?: Record<string, number>;
}

const box = (x: number, y: number): Range => ({ x: [-x, x], y: [-y, y] });

export const READY: Ready[] = [
  { name: "Sine and parabola", kind: "curves", lines: ["sin(x)", "x^2/8 - 2"], view: box(8, 4) },
  { name: "Cubic", kind: "curves", lines: ["x^3 - 3*x"], view: box(4, 4) },
  { name: "Bell curve", kind: "curves", lines: ["exp(-x^2/2)"], view: { x: [-4, 4], y: [-0.4, 1.4] } },
  { name: "Rational curve", kind: "curves", lines: ["(x^2 + 1)/(x - 1)"], view: { x: [-8, 10], y: [-12, 16] } },
  { name: "Witch of Agnesi", kind: "curves", lines: ["8/(x^2 + 4)"], view: { x: [-7, 7], y: [-0.8, 2.8] } },
  { name: "Neural network switches", kind: "curves", lines: ["1/(1 + exp(-x))", "tanh(x)", "max(0, x)"], view: { x: [-5, 5], y: [-1.6, 2.6] } },
  { name: "Fading wave", kind: "waves", lines: ["exp(-0.2*x)*sin(3*x)", "exp(-0.2*x)", "-exp(-0.2*x)"], view: { x: [-1, 12], y: [-1.4, 1.4] } },
  { name: "Sine, cosine, tangent", kind: "waves", lines: ["sin(x)", "cos(x)", "tan(x)"], view: { x: [-7, 7], y: [-3, 3] }, pi: true },
  { name: "Beats", kind: "waves", lines: ["sin(8*x) + sin(9*x)", "2*cos(x/2)"], view: { x: [-10, 10], y: [-3, 3] }, pi: true },
  { name: "Square wave from sines", kind: "waves", lines: ["4/pi*(sin(x) + sin(3*x)/3 + sin(5*x)/5 + sin(7*x)/7)", "sign(sin(x))"], view: { x: [-7, 7], y: [-2, 2] }, pi: true },
  { name: "Circle and line", kind: "shapes", lines: ["x^2 + y^2 = 9", "y = x/2 + 1"], view: box(6, 4), equal: true },
  { name: "Heart", kind: "shapes", lines: ["(x^2 + y^2 - 1)^3 = x^2*y^3"], view: { x: [-2, 2], y: [-1.4, 1.6] }, equal: true },
  { name: "Rose", kind: "shapes", lines: ["r = 3*sin(4*theta)"], view: box(5, 3.4), equal: true, paper: "polar" },
  { name: "Cardioid", kind: "shapes", lines: ["r = 2 + 2*cos(theta)"], view: { x: [-3, 6], y: [-3, 3] }, equal: true, paper: "polar" },
  { name: "Butterfly", kind: "shapes", lines: ["r = exp(sin(theta)) - 2*cos(4*theta) + sin((2*theta - pi)/24)^5"], view: { x: [-6, 6], y: [-3.4, 4.6] }, equal: true, paper: "none" },
  { name: "Lissajous", kind: "shapes", lines: ["(3*sin(3*t), 3*sin(4*t))"], view: box(5, 3.5), equal: true },
  { name: "Elliptic curve", kind: "shapes", lines: ["y^2 = x^3 - 3*x + 3"], view: { x: [-4, 5], y: [-4, 4] }, equal: true },
  { name: "Ripples", kind: "shapes", lines: ["sin(x^2 + y^2) = cos(x*y)"], view: box(5, 3.5), equal: true, paper: "none" },
  { name: "Overlapping regions", kind: "regions", lines: ["y > x^2 - 2", "x^2 + y^2 <= 4"], view: box(4, 3), equal: true },
  { name: "Feasible region", kind: "regions", lines: ["x + y <= 6", "y <= 2*x", "y >= x/3"], view: { x: [-1, 8], y: [-1, 5.4] }, equal: true },
  { name: "Tunable wave", kind: "sliders", lines: ["a*sin(b*x + c)"], view: { x: [-7, 7], y: [-3.4, 3.4] }, pi: true, values: { a: 1.5, b: 1, c: 0 } },
  { name: "Tunable parabola", kind: "sliders", lines: ["a*x^2 + b*x + c"], view: box(6, 6), values: { a: 1, b: 0, c: -2 } },
  { name: "Shifting rose", kind: "sliders", lines: ["r = 3*cos(a*theta)"], view: box(5, 3.4), equal: true, paper: "polar", values: { a: 3 } },
  { name: "Moving point", kind: "sliders", lines: ["sin(x)", "(a, sin(a))"], view: { x: [-5, 5], y: [-2, 2] }, values: { a: 1 } },
];
