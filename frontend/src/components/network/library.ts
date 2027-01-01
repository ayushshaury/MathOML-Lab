import type { DataId, Setup } from "@/lib/math/neural";

export const START: Setup = {
  data: "rings", count: 300, noise: 0.1, split: 0.3, seed: 1, features: ["x1", "x2"], hidden: [4, 3], act: "tanh", init: "auto", optimizer: "adam", rate: 0.01, batch: 16, l2: 0, own: [],
};

/** A network that learns each kind of data well, used when the data is picked */
export const FITTING: Record<DataId, Partial<Setup> & { epochs: number }> = {
  rings: { hidden: [4, 3], epochs: 150 },
  xor: { hidden: [4, 3], epochs: 150 },
  moons: { hidden: [6, 4], epochs: 200 },
  spiral: { hidden: [8, 8, 6], count: 400, noise: 0.05, epochs: 400 },
  groups: { hidden: [4], epochs: 80 },
  pinwheel: { hidden: [8, 6], count: 400, noise: 0.08, epochs: 250 },
  own: { hidden: [6, 4], batch: 8, split: 0.1, epochs: 300 },
  wave: { hidden: [8, 6], features: ["x1"], count: 160, epochs: 400 },
  bumps: { hidden: [8, 6], features: ["x1"], count: 160, epochs: 400 },
  stairs: { hidden: [8, 6], features: ["x1"], count: 160, epochs: 500 },
  digits: { hidden: [12], features: [], act: "relu", count: 1200, noise: 0.4, batch: 32, rate: 0.005, l2: 0.003, epochs: 40 },
};

/** The setup for one kind of data, starting from the usual choices */
export const setupFor = (data: DataId, more: Partial<Setup> = {}): Setup => {
  const { epochs: _, ...fit } = FITTING[data];
  return { ...START, ...fit, data, ...more };
};

export interface Idea { id: string; name: string; lesson: string; setup: Setup; epochs: number }

/** Small experiments, each of which shows one thing about neural networks */
export const IDEAS: Idea[] = [
  { id: "rings", name: "Draw a ring", lesson: "Each hidden neuron draws one line. Put together, the lines close into a ring.", setup: setupFor("rings"), epochs: 150 },
  { id: "digits", name: "Read handwriting", lesson: "Show it 1,200 drawn digits, then write one yourself. Point at a neuron to see the strokes it looks for.", setup: setupFor("digits"), epochs: 40 },
  { id: "spiral", name: "Untangle a spiral", lesson: "Three layers build on each other: lines, then corners, then curves.", setup: setupFor("spiral"), epochs: 400 },
  { id: "wave", name: "Follow a wave", lesson: "The same network can give a number instead of a class. It bends a line until it fits.", setup: setupFor("wave"), epochs: 400 },
  { id: "flat", name: "No hidden layer", lesson: "Without hidden neurons it can only draw one straight line, so a ring is out of reach however long it trains.", setup: setupFor("rings", { hidden: [] }), epochs: 150 },
  { id: "feature", name: "A better input", lesson: "Still no hidden layer, but it is given x₁² and x₂² as well. Now the ring is easy.", setup: setupFor("rings", { hidden: [], features: ["x1x1", "x2x2"], rate: 0.03 }), epochs: 150 },
  { id: "heart", name: "Learned by heart", lesson: "A big network and 60 untidy points. It gets the training points right and the test points wrong: this is overfitting.", setup: setupFor("moons", { count: 60, noise: 0.75, split: 0.4, hidden: [8, 8, 8], rate: 0.02, batch: 8, seed: 3 }), epochs: 400 },
  { id: "l2", name: "Keep it simple", lesson: "The same untidy points, with large weights made costly. The edge stays smooth and the test score holds up.", setup: setupFor("moons", { count: 60, noise: 0.75, split: 0.4, hidden: [8, 8, 8], rate: 0.02, batch: 8, seed: 3, l2: 0.01 }), epochs: 400 },
  { id: "fade", name: "The fading signal", lesson: "Five sigmoid layers. Look at Learning signal: it shrinks at every layer on its way back, so the first layers hardly learn.", setup: setupFor("rings", { hidden: [6, 6, 6, 6, 6], act: "sigmoid", optimizer: "sgd", rate: 0.1 }), epochs: 200 },
  { id: "fast", name: "Steps too big", lesson: "The learning rate is far too high, so it jumps over the answer and the loss never settles. Set it to 0.1 under Train, start again, and it works.", setup: setupFor("rings", { optimizer: "sgd", rate: 3 }), epochs: 200 },
  { id: "zero", name: "All start equal", lesson: "Every weight starts at zero, so nothing tells the neurons apart and none of them learns.", setup: setupFor("xor", { init: "zero" }), epochs: 100 },
];
