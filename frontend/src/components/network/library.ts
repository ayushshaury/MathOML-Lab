import type { DataId, Setup } from "@/lib/math/neural";

export const START: Setup = {
  data: "spiral", count: 300, noise: 0.1, split: 0.3, seed: 1, features: ["x1", "x2"], hidden: [8, 6], act: "tanh", init: "auto", optimizer: "adam", rate: 0.01, batch: 16, l2: 0, own: [],
};

/** A network that learns each kind of data well, used when the data is picked */
export const FITTING: Record<DataId, Partial<Setup> & { epochs: number }> = {
  rings: { hidden: [8, 6], epochs: 120 },
  xor: { hidden: [8, 6], epochs: 120 },
  moons: { hidden: [8, 8], epochs: 150 },
  spiral: { hidden: [12, 12, 8], count: 400, noise: 0.05, epochs: 300 },
  groups: { hidden: [8, 6], epochs: 80 },
  pinwheel: { hidden: [12, 8], count: 400, noise: 0.08, epochs: 200 },
  own: { hidden: [8, 6], batch: 8, split: 0.1, epochs: 300 },
  wave: { hidden: [12, 8], features: ["x1"], count: 160, epochs: 400 },
  bumps: { hidden: [12, 8], features: ["x1"], count: 160, epochs: 400 },
  stairs: { hidden: [12, 8], features: ["x1"], count: 160, epochs: 500 },
  digits: { hidden: [16, 12], features: [], act: "relu", count: 1200, noise: 0.4, batch: 32, rate: 0.003, l2: 0.003, epochs: 40 },
};

/** The setup for one kind of data, starting from the usual choices */
export const setupFor = (data: DataId, more: Partial<Setup> = {}): Setup => {
  const { epochs: _, ...fit } = FITTING[data];
  return { ...START, ...fit, data, ...more };
};

export interface Idea { id: string; name: string; tag: string; lesson: string; setup: Setup; epochs: number }

const untidy: Partial<Setup> = { count: 60, noise: 0.75, split: 0.4, hidden: [8, 8, 8], rate: 0.02, batch: 8, seed: 3 };

/** Small experiments, each of which shows one thing about neural networks */
export const IDEAS: Idea[] = [
  { id: "spiral", name: "Two spirals", tag: "Classification", lesson: "A classic benchmark that no linear model can solve. Each layer builds on the last: half-planes, then corners, then curves.", setup: setupFor("spiral"), epochs: 300 },
  { id: "digits", name: "Handwritten digits", tag: "Image recognition", lesson: "144 pixels in, ten classes out. Train it, then write a digit yourself. Point at a neuron in the first layer to see its weights as an image.", setup: setupFor("digits"), epochs: 40 },
  { id: "wave", name: "Function approximation", tag: "Regression", lesson: "With a linear output and squared error, the same network fits a continuous function.", setup: setupFor("wave"), epochs: 400 },
  { id: "pinwheel", name: "Multi-class softmax", tag: "Classification", lesson: "Three classes share one softmax output, trained with cross-entropy.", setup: setupFor("pinwheel"), epochs: 200 },
  { id: "flat", name: "Linear model", tag: "Underfitting", lesson: "No hidden layers, so this is logistic regression. Its boundary is a straight line and cannot close around the inner class.", setup: setupFor("rings", { hidden: [] }), epochs: 150 },
  { id: "feature", name: "Feature engineering", tag: "Inputs", lesson: "Still a linear model, but it is given x₁² and x₂². In those inputs the rings are linearly separable.", setup: setupFor("rings", { hidden: [], features: ["x1x1", "x2x2"], rate: 0.03 }), epochs: 150 },
  { id: "heart", name: "Overfitting", tag: "Generalisation", lesson: "177 parameters and 36 noisy training samples. Training accuracy rises to 100% while the test loss climbs.", setup: setupFor("moons", untidy), epochs: 400 },
  { id: "l2", name: "L2 regularisation", tag: "Generalisation", lesson: "The same noisy samples with weight decay. The boundary stays smooth and the test accuracy recovers.", setup: setupFor("moons", { ...untidy, l2: 0.01 }), epochs: 400 },
  { id: "fade", name: "Vanishing gradients", tag: "Optimisation", lesson: "Five sigmoid layers. Gradient flow shows the gradient shrinking about a thousand times on its way back to the first layer.", setup: setupFor("rings", { hidden: [6, 6, 6, 6, 6], act: "sigmoid", optimizer: "sgd", rate: 0.1 }), epochs: 200 },
  { id: "fast", name: "Learning rate too high", tag: "Optimisation", lesson: "At η = 3 each step overshoots, and the loss never settles. Set it to 0.1 under Training and start again.", setup: setupFor("rings", { hidden: [4, 3], optimizer: "sgd", rate: 3 }), epochs: 200 },
  { id: "zero", name: "Symmetry problem", tag: "Initialisation", lesson: "Every weight starts at zero, so all neurons in a layer get the same gradient and can never become different.", setup: setupFor("xor", { init: "zero" }), epochs: 100 },
];
