import { DATA, FEATURES, featuresFor, REACH, type Act, type DataId, type FeatureId, type Init, type Mark, type Net, type Optimizer, type OwnPoint, type Setup, type Split } from "@/lib/math/neural";
import { setupFor } from "./library";

/* ------------------------------------------------------------------ */
/* Limits, shared by the controls and by links                         */
/* ------------------------------------------------------------------ */

export const MOST = { layers: 6, neurons: 16, digitNeurons: 20, own: 300 };
export const neuronsFor = (data: DataId) => (data === "digits" ? MOST.digitNeurons : MOST.neurons);
export const countRange = (data: DataId): [number, number, number] => (data === "digits" ? [200, 2000, 100] : [20, 600, 10]);
export const BATCHES = [1, 4, 8, 16, 32, 64, 128];

/* ------------------------------------------------------------------ */
/* Links                                                               */
/* ------------------------------------------------------------------ */

export const LINK = "#network?";

export function toLink(s: Setup): string {
  const q = new URLSearchParams({ d: s.data, n: String(s.count), z: String(s.noise), t: String(s.split), s: String(s.seed), f: s.features.join(), h: s.hidden.join(), a: s.act, i: s.init, o: s.optimizer, r: String(s.rate), b: String(s.batch), l: String(s.l2) });
  if (s.data === "own") q.set("p", s.own.map((p) => `${p.x.toFixed(2)}_${p.y.toFixed(2)}_${p.c}`).join("~"));
  return LINK + q;
}

/** Reads a link, and puts anything missing or out of range back to the usual choice. */
export function fromLink(hash: string): Setup | null {
  if (!hash.startsWith(LINK)) return null;
  const q = new URLSearchParams(hash.slice(LINK.length));
  const data = q.get("d") as DataId;
  if (!Object.hasOwn(DATA, data)) return null;
  const usual = setupFor(data);
  const number = (key: string, lo: number, hi: number, or: number) => {
    const v = Number(q.get(key) ?? NaN);
    return Number.isFinite(v) && v >= lo && v <= hi ? v : or;
  };
  const oneOf = <T extends string>(key: string, all: readonly T[], or: T) => (all.includes(q.get(key) as T) ? (q.get(key) as T) : or);
  const allowed = featuresFor(data);
  const features = (q.get("f") ?? "").split(",").filter((f): f is FeatureId => allowed.includes(f as FeatureId));
  const hidden = q.has("h") ? q.get("h")!.split(",").filter(Boolean).map(Number) : usual.hidden;
  const sound = hidden.length <= MOST.layers && hidden.every((n) => Number.isInteger(n) && n >= 1 && n <= neuronsFor(data));
  const [least, most] = countRange(data);
  const own = (q.get("p") ?? "").split("~").slice(0, MOST.own).flatMap((p): OwnPoint[] => {
    const [x, y, c] = p.split("_").map(Number);
    return Math.abs(x) <= REACH && Math.abs(y) <= REACH && (c === 0 || c === 1) ? [{ x, y, c }] : [];
  });
  return {
    data, own,
    count: Math.round(number("n", least, most, usual.count)),
    noise: number("z", 0, 1, usual.noise),
    split: number("t", 0.1, 0.5, usual.split),
    seed: Math.round(number("s", 1, 1e6, 1)),
    features: features.length ? allowed.filter((f) => features.includes(f)) : usual.features,
    hidden: sound ? hidden : usual.hidden,
    act: oneOf<Act>("a", ["tanh", "relu", "leaky", "sigmoid", "swish", "linear"], usual.act),
    init: oneOf<Init>("i", ["auto", "large", "tiny", "zero"], usual.init),
    optimizer: oneOf<Optimizer>("o", ["sgd", "momentum", "rmsprop", "adam"], usual.optimizer),
    rate: number("r", 1e-5, 10, usual.rate),
    batch: BATCHES.includes(Number(q.get("b"))) ? Number(q.get("b")) : usual.batch,
    l2: number("l", 0, 1, usual.l2),
  };
}

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

export const historyCsv = (marks: Mark[], curve: boolean) =>
  [`epoch,train_loss,test_loss,${curve ? "train_r2,test_r2" : "train_accuracy,test_accuracy"}`, ...marks.map((m) => [m.epoch, m.train.loss, m.test.loss, m.train.good, m.test.good].map((v) => (Number.isFinite(v) ? +v.toPrecision(8) : "")).join())].join("\n") + "\n";

export const modelJson = (s: Setup, net: Net, epoch: number) =>
  JSON.stringify({ task: net.task, inputs: s.data === "digits" ? "12 x 12 pixels, top row first" : s.features, sizes: net.sizes, activation: net.act, output: { binary: "sigmoid", multi: "softmax", curve: "linear" }[net.task], epochs: epoch, layers: net.layers.map((l) => ({ weights: Array.from({ length: l.to }, (_, j) => Array.from(l.w.subarray(j * l.from, (j + 1) * l.from), (v) => +v.toPrecision(8))), biases: Array.from(l.b, (v) => +v.toPrecision(8)) })) }, null, 1);

/** Every digit on one line: its 144 pixels, its number, and 1 if it is a test digit */
export const digitsCsv = (d: Split) =>
  [...d.train.map((s) => [s, 0] as const), ...d.test.map((s) => [s, 1] as const)].map(([s, test]) => [...Array.from(s.input, (v) => +v.toFixed(3)), s.t, test].join()).join("\n") + "\n";

const rows = (set: Split["train"], curve: boolean) => {
  const all = set.map((s) => `[${s.x.toFixed(3)}, ${curve ? "" : `${s.y.toFixed(3)}, `}${curve ? s.t.toFixed(3) : s.t}]`);
  const lines: string[] = [];
  for (let i = 0; i < all.length; i += 6) lines.push("    " + all.slice(i, i + 6).join(", "));
  return `np.array([\n${lines.join(",\n")}\n])`;
};

/** The start both programs share: the data, the inputs and the settings */
function opening(s: Setup, d: Split): string {
  const curve = DATA[s.data].task === "curve";
  if (s.data === "digits") return `# digits.csv was saved with this code. Keep both in the same folder.
data = np.loadtxt("digits.csv", delimiter=",")
held = data[:, -1] == 1
X, y = data[~held, :-2], data[~held, -2]
X_test, y_test = data[held, :-2], data[held, -2]
`;
  return `# Each row: ${curve ? "x, height" : "x1, x2, class"}
train = ${rows(d.train, curve)}
test = ${rows(d.test, curve)}


def inputs(x):
    return np.column_stack([${s.features.map((f) => FEATURES[f].python).join(", ")}])


X, y = inputs(train), train[:, -1]
X_test, y_test = inputs(test), test[:, -1]
`;
}
const sizesLine = (s: Setup) => `[X.shape[1], ${s.hidden.map((n) => `${n}, `).join("")}${DATA[s.data].task === "multi" ? DATA[s.data].classes : 1}]`;
const spreadLine = (s: Setup) => {
  const bends = s.act === "relu" || s.act === "leaky" || s.act === "swish";
  return { auto: bends ? "np.sqrt(2 / a) if l < len(sizes) - 2 else np.sqrt(2 / (a + b))" : "np.sqrt(2 / (a + b))", large: "2.0", tiny: "0.01", zero: "0.0" }[s.init];
};

/** The same network from scratch: only NumPy, and every step of backpropagation written out */
export function numpyCode(s: Setup, d: Split, epochs: number): string {
  const { task, classes } = DATA[s.data];
  const act = {
    tanh: ["np.tanh(z)", "1 - np.tanh(z) ** 2"], relu: ["np.maximum(0, z)", "(z > 0).astype(float)"], leaky: ["np.where(z > 0, z, 0.01 * z)", "np.where(z > 0, 1.0, 0.01)"],
    sigmoid: ["sigmoid(z)", "sigmoid(z) * (1 - sigmoid(z))"], swish: ["z * sigmoid(z)", "sigmoid(z) * (1 + z * (1 - sigmoid(z)))"], linear: ["z", "np.ones_like(z)"],
  }[s.act];
  const out = { binary: "sigmoid(z)", multi: "softmax(z)", curve: "z" }[task];
  const loss = { binary: "-np.mean(t * np.log(p + 1e-12) + (1 - t) * np.log(1 - p + 1e-12))", multi: "-np.mean(np.sum(t * np.log(p + 1e-12), axis=1))", curve: "0.5 * np.mean((p - t) ** 2)" }[task];
  const good = { binary: "np.mean((p > 0.5) == t)", multi: "np.mean(p.argmax(axis=1) == t.argmax(axis=1))", curve: "1 - np.sum((p - t) ** 2) / np.sum((t - t.mean()) ** 2)" }[task];
  const step = {
    sgd: "        param -= RATE * g",
    momentum: "        m[k] = 0.9 * m[k] + g\n        param -= RATE * m[k]",
    rmsprop: "        v[k] = 0.99 * v[k] + 0.01 * g ** 2\n        param -= RATE * g / (np.sqrt(v[k]) + 1e-8)",
    adam: "        m[k] = 0.9 * m[k] + 0.1 * g\n        v[k] = 0.999 * v[k] + 0.001 * g ** 2\n        param -= RATE * (m[k] / (1 - 0.9 ** step)) / (np.sqrt(v[k] / (1 - 0.999 ** step)) + 1e-8)",
  }[s.optimizer];
  return `"""A neural network from scratch, made with MathOML. Needs only NumPy and Matplotlib."""
import matplotlib.pyplot as plt
import numpy as np

EPOCHS, BATCH, RATE, L2 = ${epochs}, ${s.batch}, ${s.rate}, ${s.l2}
rng = np.random.default_rng(${s.seed})

${opening(s, d)}${task === "multi" ? `T, T_test = np.eye(${classes})[y.astype(int)], np.eye(${classes})[y_test.astype(int)]` : "T, T_test = y[:, None], y_test[:, None]"}


def sigmoid(z):
    return 1 / (1 + np.exp(-np.clip(z, -500, 500)))

${task === "multi" ? `
def softmax(z):
    e = np.exp(z - z.max(axis=1, keepdims=True))
    return e / e.sum(axis=1, keepdims=True)

` : ""}
def act(z):
    return ${act[0]}


def slope(z):
    return ${act[1]}


sizes = ${sizesLine(s)}
W, B = [], []
for l, (a, b) in enumerate(zip(sizes, sizes[1:])):
    W.append(rng.normal(size=(a, b)) * (${spreadLine(s)}))
    B.append(np.zeros(b))


def forward(x):
    """Returns the sums z and the outputs a of every layer."""
    zs, outs = [], [x]
    for l in range(len(W)):
        z = outs[-1] @ W[l] + B[l]
        zs.append(z)
        outs.append(act(z) if l < len(W) - 1 else ${out})
    return zs, outs


def backward(zs, outs, t):
    """Sends the error back and returns the gradient of every weight and bias."""
    error = (outs[-1] - t) / len(t)
    grads_w, grads_b = [None] * len(W), [None] * len(W)
    for l in reversed(range(len(W))):
        grads_w[l] = outs[l].T @ error
        grads_b[l] = error.sum(axis=0)
        if l > 0:
            error = (error @ W[l].T) * slope(zs[l - 1])
    return grads_w + grads_b


def measure(x, t):
    p = forward(x)[1][-1]
    return ${loss}, ${good}


params = W + B
m = [np.zeros_like(p) for p in params]
v = [np.zeros_like(p) for p in params]
step = 0
history = []
for epoch in range(1, EPOCHS + 1):
    order = rng.permutation(len(X))
    for i in range(0, len(X), BATCH):
        part = order[i:i + BATCH]
        zs, outs = forward(X[part])
        step += 1
        for k, (param, g) in enumerate(zip(params, backward(zs, outs, T[part]))):
            g = g + L2 * param
${step.replace(/^ {8}/gm, "            ")}
    history.append((*measure(X, T), *measure(X_test, T_test)))
    if epoch == 1 or epoch % max(1, EPOCHS // 10) == 0:
        print(f"epoch {epoch:4d}  loss {history[-1][0]:.4f}  test loss {history[-1][2]:.4f}  test ${task === "curve" ? "R2" : "accuracy"} {history[-1][3]:.3f}")

history = np.array(history)
plt.plot(history[:, 0], label="Training")
plt.plot(history[:, 2], label="Test")
plt.xlabel("Epoch")
plt.ylabel("Loss")
plt.legend()
plt.show()
`;
}

export function torchCode(s: Setup, d: Split, epochs: number): string {
  const { task } = DATA[s.data];
  const act = { tanh: "nn.Tanh()", relu: "nn.ReLU()", leaky: "nn.LeakyReLU(0.01)", sigmoid: "nn.Sigmoid()", swish: "nn.SiLU()", linear: "nn.Identity()" }[s.act];
  const optimizer = { sgd: "SGD(model.parameters(), lr=RATE", momentum: "SGD(model.parameters(), lr=RATE, momentum=0.9", rmsprop: "RMSprop(model.parameters(), lr=RATE", adam: "Adam(model.parameters(), lr=RATE" }[s.optimizer];
  const loss = { binary: "nn.functional.binary_cross_entropy_with_logits(z[:, 0], t)", multi: "nn.functional.cross_entropy(z, t.long())", curve: "0.5 * nn.functional.mse_loss(z[:, 0], t)" }[task];
  const good = { binary: "((z[:, 0] > 0) == (t > 0.5)).float().mean()", multi: "(z.argmax(dim=1) == t).float().mean()", curve: "1 - ((z[:, 0] - t) ** 2).sum() / ((t - t.mean()) ** 2).sum()" }[task];
  return `"""A neural network in PyTorch, made with MathOML."""
import numpy as np
import torch
from torch import nn

EPOCHS, BATCH, RATE, L2 = ${epochs}, ${s.batch}, ${s.rate}, ${s.l2}
torch.manual_seed(${s.seed})

${opening(s, d)}X, y, X_test, y_test = (torch.tensor(q, dtype=torch.float32) for q in (X, y, X_test, y_test))

sizes = ${sizesLine(s)}
layers = []
for l, (a, b) in enumerate(zip(sizes, sizes[1:])):
    line = nn.Linear(a, b)
    nn.init.normal_(line.weight, std=float(${spreadLine(s)}))
    nn.init.zeros_(line.bias)
    layers += [line, ${act}] if l < len(sizes) - 2 else [line]
model = nn.Sequential(*layers)
optimizer = torch.optim.${optimizer}, weight_decay=L2)


def loss_of(z, t):
    return ${loss}


def good(z, t):
    return ${good}


for epoch in range(1, EPOCHS + 1):
    for part in torch.randperm(len(X)).split(BATCH):
        optimizer.zero_grad()
        loss_of(model(X[part]), y[part]).backward()
        optimizer.step()
    if epoch == 1 or epoch % max(1, EPOCHS // 10) == 0:
        with torch.no_grad():
            z, z_test = model(X), model(X_test)
            print(f"epoch {epoch:4d}  loss {loss_of(z, y):.4f}  test loss {loss_of(z_test, y_test):.4f}  test ${task === "curve" ? "R2" : "accuracy"} {good(z_test, y_test):.3f}")
`;
}
